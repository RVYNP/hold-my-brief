import { describe, expect, it } from 'vitest';
import { BACKGROUND_OCR_CONCURRENCY, OcrQueue } from '../src/ocr-queue';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('OcrQueue', () => {
  it('caps concurrent background OCR tasks at BACKGROUND_OCR_CONCURRENCY and completes all pages', async () => {
    expect(BACKGROUND_OCR_CONCURRENCY).toBe(2);
    const queue = new OcrQueue<string>(BACKGROUND_OCR_CONCURRENCY);
    const gates = new Map<number, ReturnType<typeof deferred<string>>>();
    let inFlight = 0;
    let peak = 0;
    const started: number[] = [];

    const promises = [1, 2, 3, 4, 5, 6].map(page => {
      const gate = deferred<string>();
      gates.set(page, gate);
      return queue.enqueue(page, async () => {
        started.push(page);
        inFlight++;
        peak = Math.max(peak, inFlight);
        try {
          return await gate.promise;
        } finally {
          inFlight--;
        }
      }, 'background');
    });

    expect(started).toEqual([1, 2]);
    expect(queue.activeCount).toBe(2);
    expect(queue.pendingCount).toBe(4);

    // Finish pages out of order and verify concurrency never exceeds 2
    gates.get(2)!.resolve('p2');
    await promises[1];
    expect(started).toEqual([1, 2, 3]);
    expect(peak).toBe(2);

    gates.get(1)!.resolve('p1');
    gates.get(3)!.resolve('p3');
    gates.get(4)!.resolve('p4');
    gates.get(5)!.resolve('p5');
    gates.get(6)!.resolve('p6');

    const results = await Promise.all(promises);
    expect(results).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    expect(peak).toBe(2);
    expect(queue.activeCount).toBe(0);
    expect(queue.pendingCount).toBe(0);
  });

  it('deduplicates queued and in-flight requests for the same page', async () => {
    const queue = new OcrQueue<string>(2);
    const gate1 = deferred<string>();
    const gate2 = deferred<string>();
    const gate3 = deferred<string>();
    const runs = new Map<number, number>();

    const makeRunner = (page: number, gate: ReturnType<typeof deferred<string>>) => async () => {
      runs.set(page, (runs.get(page) ?? 0) + 1);
      return gate.promise;
    };

    const p1a = queue.enqueue(1, makeRunner(1, gate1), 'background');
    const p2 = queue.enqueue(2, makeRunner(2, gate2), 'background');
    const p3a = queue.enqueue(3, makeRunner(3, gate3), 'background');

    // Duplicate of in-flight page 1 and duplicate of queued page 3
    const p1b = queue.enqueue(1, makeRunner(1, gate1), 'urgent');
    const p3b = queue.enqueue(3, makeRunner(3, gate3), 'background');

    expect(queue.has(1)).toBe(true);
    expect(queue.has(3)).toBe(true);

    gate1.resolve('one');
    gate2.resolve('two');
    gate3.resolve('three');

    expect(await Promise.all([p1a, p1b, p2, p3a, p3b])).toEqual(['one', 'one', 'two', 'three', 'three']);
    expect(runs.get(1)).toBe(1);
    expect(runs.get(2)).toBe(1);
    expect(runs.get(3)).toBe(1);
  });

  it('prioritizes urgent on-demand requests ahead of queued background pages and promotes queued pages', async () => {
    const queue = new OcrQueue<string>(2);
    const gates = new Map<number, ReturnType<typeof deferred<string>>>();
    const order: number[] = [];

    const runPage = (page: number) => {
      let gate = gates.get(page);
      if (!gate) {
        gate = deferred<string>();
        gates.set(page, gate);
      }
      return async () => {
        order.push(page);
        return gate.promise;
      };
    };

    // Fill both slots with background pages 1 and 2, then queue 3, 4, 5
    const p1 = queue.enqueue(1, runPage(1), 'background');
    const p2 = queue.enqueue(2, runPage(2), 'background');
    const p3 = queue.enqueue(3, runPage(3), 'background');
    const p4 = queue.enqueue(4, runPage(4), 'background');
    const p5 = queue.enqueue(5, runPage(5), 'background');

    // Urgent request for new page 9, then promote already-queued page 5 to urgent
    const p9 = queue.enqueue(9, runPage(9), 'urgent');
    const p5Urgent = queue.enqueue(5, runPage(5), 'urgent');

    expect(order).toEqual([1, 2]);

    gates.get(1)!.resolve('1');
    await p1;
    expect(order).toEqual([1, 2, 9]);

    gates.get(2)!.resolve('2');
    await p2;
    expect(order).toEqual([1, 2, 9, 5]);

    for (const [page, gate] of gates.entries()) {
      if (page > 2) gate.resolve(String(page));
    }
    const results = await Promise.all([p1, p2, p3, p4, p5, p5Urgent, p9]);
    expect(results).toEqual(['1', '2', '3', '4', '5', '5', '9']);
    expect(order).toEqual([1, 2, 9, 5, 3, 4]);
  });

  it('drops pending queued pages on cancel() and ignores subsequent enqueues', async () => {
    const queue = new OcrQueue<string>(2);
    const gate1 = deferred<string>();
    const gate2 = deferred<string>();
    const started: number[] = [];

    const p1 = queue.enqueue(1, async () => { started.push(1); return gate1.promise; }, 'background');
    const p2 = queue.enqueue(2, async () => { started.push(2); return gate2.promise; }, 'background');
    const p3 = queue.enqueue(3, async () => { started.push(3); return '3'; }, 'background');
    const p4 = queue.enqueue(4, async () => { started.push(4); return '4'; }, 'urgent');

    expect(started).toEqual([1, 2]);

    queue.cancel();

    // Pending jobs resolve immediately to undefined and never start
    expect(await p3).toBeUndefined();
    expect(await p4).toBeUndefined();
    expect(queue.pendingCount).toBe(0);

    // Resolving in-flight jobs after cancel() must not start any more work
    gate1.resolve('late-1');
    gate2.reject(new Error('late-error'));
    expect(await p1).toBeUndefined();
    expect(await p2).toBeUndefined();
    expect(started).toEqual([1, 2]);

    // Enqueue after cancel() is a no-op
    const p5 = queue.enqueue(5, async () => { started.push(5); return '5'; }, 'urgent');
    expect(await p5).toBeUndefined();
    expect(started).toEqual([1, 2]);
  });

  it('supports per-request AbortSignal for queued tasks and recovers from task failures', async () => {
    const queue = new OcrQueue<string>(1);
    const gate1 = deferred<string>();
    const ac = new AbortController();
    const started: number[] = [];

    const p1 = queue.enqueue(1, async () => {
      started.push(1);
      return gate1.promise;
    }, 'background');
    const p2 = queue.enqueue(2, async () => {
      started.push(2);
      return 'two';
    }, 'background', ac.signal);
    const p3 = queue.enqueue(3, async () => {
      started.push(3);
      return 'three';
    }, 'background');

    ac.abort();
    expect(await p2).toBeUndefined();

    // Even if page 1 fails, page 3 must still run and complete
    gate1.reject(new Error('boom'));
    await expect(p1).rejects.toThrow('boom');
    expect(await p3).toBe('three');
    expect(started).toEqual([1, 3]);
  });
});
