// The full arrival sequence and reader card unfold helper, from a marker's durations.
import type { State } from './base';
import type { CardAttrs } from './attrs';
import { cardProgress, type Timings } from './motion';
import { lerp } from './util';

export type SeqStep = [State, number, number];
export interface Sequence { plan: SeqStep[]; end: number; tArrive: number }

export function planSequence(D: Record<State, number>): Sequence {
  const L = Math.max(1.6, D.listening), A = D.acting + .15, t1 = 2.4 + L, tArrive = t1 + .1 + 2 * A;
  const plan: SeqStep[] = [['idle', 0, 2.4], ['listening', 2.4, t1], ['idle', t1, t1 + .1], ['acting', t1 + .1, t1 + .1 + A], ['acting', t1 + .1 + A, tArrive], ['arriving', tArrive, tArrive + D.arriving + .2], ['idle', tArrive + D.arriving + .2, 99]];
  return { plan, end: tArrive + D.arriving + .9, tArrive };
}

/** state and local time at sequence time t */
export function seqAt(seq: Sequence, t: number): [State, number] {
  for (const [s, a, b] of seq.plan) if (t < b) return [s, t - a];
  return ['idle', t - seq.plan[seq.plan.length - 1][1]];
}

/** Stage peak times per state for contact sheets (r4 family and the seal motion differ). */
export const peaks = (r4: boolean): Record<State, number> => r4 ? { idle: 1.0, listening: .6, acting: .25, arriving: .75 } : { idle: 1.0, listening: .12, acting: .14, arriving: .31 };

/** The reader card at `t` s into arriving: opacity and scale. */
export function cardAt(m: Timings, c: CardAttrs, t: number): { visible: boolean; opacity: number; scale: number } {
  if (!c.enabled) return { visible: false, opacity: 0, scale: 1 };
  const p = cardProgress(m, c.lag, c.span, t);
  return { visible: p > 0, opacity: p, scale: lerp(c.scaleFrom, 1, p) };
}
