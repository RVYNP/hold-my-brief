/** Maximum number of concurrent PDF OCR tasks allowed in flight at once. */
export const BACKGROUND_OCR_CONCURRENCY = 2;

export type OcrPriority = 'urgent' | 'background';

type Deferred<T> = {
  promise: Promise<T | undefined>;
  resolve: (value: T | undefined) => void;
  reject: (reason?: unknown) => void;
};

type QueuedJob<T> = {
  page: number;
  priority: OcrPriority;
  run: () => Promise<T>;
  deferred: Deferred<T>;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T | undefined) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T | undefined>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Bounded-concurrency priority queue for per-page PDF OCR.
 *
 * - Caps concurrent OCR tasks (default 2) so rapid page-flipping never saturates
 *   Apple Vision / worker threads.
 * - Deduplicates by page number: requesting a page that is already queued or running
 *   shares the existing task instead of firing a duplicate OCR call.
 * - Prioritizes on-demand (`urgent`) requests ahead of queued `background` warm-ups
 *   (and promotes an already-queued background page if requested urgently).
 * - Supports tab-close / dispose cancellation (`cancel()`) and per-request `AbortSignal`.
 */
export class OcrQueue<T> {
  private readonly limit: number;
  private queue: QueuedJob<T>[] = [];
  private running = new Map<number, Deferred<T>>();
  private cancelled = false;

  constructor(limit = BACKGROUND_OCR_CONCURRENCY) {
    this.limit = Math.max(1, Math.floor(limit));
  }

  /** True if `page` is currently queued or running. */
  has(page: number): boolean {
    return this.running.has(page) || this.queue.some(job => job.page === page);
  }

  /** Number of OCR tasks currently executing. */
  get activeCount(): number {
    return this.running.size;
  }

  /** Number of OCR tasks waiting for a concurrency slot. */
  get pendingCount(): number {
    return this.queue.length;
  }

  enqueue(
    page: number,
    run: () => Promise<T>,
    priority: OcrPriority = 'background',
    signal?: AbortSignal,
  ): Promise<T | undefined> {
    if (this.cancelled || signal?.aborted) {
      return Promise.resolve(undefined);
    }

    const inFlight = this.running.get(page);
    if (inFlight) {
      return inFlight.promise;
    }

    const existingIdx = this.queue.findIndex(job => job.page === page);
    if (existingIdx >= 0) {
      const existing = this.queue[existingIdx];
      if (priority === 'urgent' && existing.priority !== 'urgent') {
        existing.priority = 'urgent';
        this.queue.splice(existingIdx, 1);
        this.insert(existing);
      }
      return existing.deferred.promise;
    }

    const job: QueuedJob<T> = {
      page,
      priority,
      run,
      deferred: createDeferred<T>(),
    };

    if (signal) {
      signal.addEventListener('abort', () => {
        const idx = this.queue.indexOf(job);
        if (idx >= 0) {
          this.queue.splice(idx, 1);
          job.deferred.resolve(undefined);
        }
      }, { once: true });
    }

    this.insert(job);
    this.pump();
    return job.deferred.promise;
  }

  /** Cancels all pending queued jobs and prevents any further jobs from starting. */
  cancel(): void {
    this.cancelled = true;
    const dropped = this.queue.splice(0);
    for (const job of dropped) {
      job.deferred.resolve(undefined);
    }
  }

  private insert(job: QueuedJob<T>): void {
    if (job.priority === 'urgent') {
      const firstBg = this.queue.findIndex(q => q.priority !== 'urgent');
      if (firstBg < 0) this.queue.push(job);
      else this.queue.splice(firstBg, 0, job);
    } else {
      this.queue.push(job);
    }
  }

  private pump(): void {
    while (!this.cancelled && this.running.size < this.limit && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.running.set(job.page, job.deferred);
      void this.execute(job);
    }
  }

  private async execute(job: QueuedJob<T>): Promise<void> {
    try {
      const result = await job.run();
      job.deferred.resolve(this.cancelled ? undefined : result);
    } catch (error) {
      if (this.cancelled) job.deferred.resolve(undefined);
      else job.deferred.reject(error);
    } finally {
      this.running.delete(job.page);
      this.pump();
    }
  }
}
