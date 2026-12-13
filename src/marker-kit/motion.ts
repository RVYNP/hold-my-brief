// Motion layer: preset + overridable timings -> per-state channels (`Ch`).
import type { SealLook, State } from './base';
import type { MotionAttrs } from './attrs';
import { backOut, clamp01, eases, expoOut, io, lerp, mod, quintIO, seg, spring, type EaseName } from './util';

export type { State };
export const states: State[] = ['idle', 'listening', 'acting', 'arriving'];
export const loops: Record<State, boolean> = { idle: true, listening: true, acting: false, arriving: false };

export interface Ch {
  hop: number;
  flareGain: number; lit: number; ring: number; pulse: number;
  band: number; bandGain: number;
  symbolOn: boolean; ribbon: number; travel: number;
  pop: number; squash: number; tilt: number; bob: number; lift: number; shake: [number, number];
  sheen: number;
  burst: number; burstGain: number;
  scramble: number;
  spin: number; twist: number;
  tick: number;
  trail: number;
  fade: number;
}

export const rest = (): Ch => ({
  hop: 0, flareGain: 1, lit: 0, ring: 0, pulse: 0, band: -1, bandGain: 0, symbolOn: true, ribbon: 1, travel: 1,
  pop: 0, squash: 0, tilt: 0, bob: 0, lift: 0, shake: [0, 0], sheen: -1, burst: 0, burstGain: 0, scramble: 0,
  spin: 0, twist: 0, tick: 0, trail: 0, fade: 1,
});

const sealDuration: Record<State, number> = { idle: 4.8, listening: 1.6, acting: .5, arriving: .6 };

function sealChannels(state: State, t: number, look: SealLook, reduced = false): Ch {
  const c = rest(), side = look.tabSide;
  if (state === 'idle') {
    const period = sealDuration.idle * look.tempo; t = mod(t, period);
    c.tick = Math.floor(t * 6);
    if (reduced) { c.tick = 0; return c; }
    const quarter = period / 4, k = Math.floor(t / quarter);
    c.hop = (k + backOut(seg(t - k * quarter, 0, .16), 2.2)) / 4;
    c.bob = Math.sin(2 * Math.PI * 2 * t / period);
    c.tilt = .035 * Math.sin(2 * Math.PI * t / period + 1) * side;
    c.spin = (t / period) * 2 * Math.PI;
    return c;
  }
  if (state === 'listening') {
    const period = sealDuration.listening * look.tempo; t = mod(t, period);
    const p = t / period, pulse = reduced ? .5 : expoOut(seg(p, 0, .07)) * (1 - io(seg(p, .07, .55)));
    c.lit = 1; c.flareGain = .8 + .3 * pulse; c.ring = .55 + .45 * pulse; c.pulse = pulse; c.lift = 2; c.tick = reduced ? 0 : Math.floor(t * 8);
    return c;
  }
  if (state === 'acting') {
    if (reduced) { if (t < .5) { c.band = .5; c.bandGain = .7; c.flareGain = 1.3; c.burst = .5; c.burstGain = .7; c.sheen = .5; c.scramble = .5; } return c; }
    const t1 = t - .05, on = clamp01(t1 / .03);
    c.tick = Math.floor(t * 30);
    c.pop = t < .05 ? -.06 * io(seg(t, 0, .05)) : .13 * spring(t1, 4.5, 9) * on;
    c.flareGain = 1 + .35 * expoOut(seg(t, .05, .12)) * (1 - io(seg(t, .12, .5)));
    c.band = lerp(-.35, 1.35, expoOut(seg(t, .04, .34))); c.bandGain = 1 - io(seg(t, .28, .48));
    c.burst = expoOut(seg(t, .05, .32)); c.burstGain = t < .05 ? 0 : 1 - seg(t, .18, .5);
    c.sheen = t < .04 ? -1 : lerp(-.4, 1.4, io(seg(t, .04, .36)));
    c.tilt = .16 * spring(t1, 3.2, 8) * on * side;
    const sk = t > .05 && t < .2 ? 1 - seg(t, .05, .2) : 0; c.shake = [Math.round(Math.sin(t * 211) * 1.4 * sk), Math.round(Math.cos(t * 157) * 1.4 * sk)];
    c.spin = 1.6 * expoOut(seg(t, .04, .4)); c.twist = 1.8 * expoOut(seg(t, .04, .1)) * (1 - io(seg(t, .1, .5)));
    c.scramble = t < .04 ? 0 : 1 - seg(t, .22, .46);
    return c;
  }
  if (reduced) { c.ribbon = 1; c.travel = 1; if (t < .6) { c.lit = .7; c.flareGain = 1.4; c.sheen = .5; } return c; }
  const land = t - .26;
  c.tick = Math.floor(t * 30);
  c.travel = quintIO(seg(t, 0, .26));
  c.trail = t < .26 ? 1 : 1 - seg(t, .26, .5);
  c.squash = t < .26 ? .07 * Math.sin(Math.PI * seg(t, 0, .26)) : -.18 * spring(land, 5, 11);
  c.pop = t < .26 ? -.12 * expoOut(seg(t, 0, .06)) : -.12 * (1 - backOut(seg(t, .26, .38), 2.6));
  c.flareGain = t < .26 ? 1 - .6 * expoOut(seg(t, 0, .06)) : lerp(.4, 1 + .4 * (1 - io(seg(t, .31, .6))), expoOut(seg(t, .26, .3)));
  c.lit = t < .26 ? .7 : .7 * (1 - io(seg(t, .3, .6)));
  c.symbolOn = !((t >= .34 && t < .39) || (t >= .44 && t < .49));
  c.ribbon = expoOut(seg(t, .3, .52));
  c.tilt = (t < .26 ? -.22 * (1 - quintIO(seg(t, 0, .26))) : .12 * spring(land, 3.5, 9)) * side;
  c.sheen = t < .26 ? -1 : lerp(-.4, 1.4, io(seg(t, .26, .56)));
  c.burst = expoOut(seg(t, .26, .45)); c.burstGain = t < .26 ? 0 : 1 - seg(t, .3, .6);
  c.scramble = t < .26 ? 1 : 1 - seg(t, .26, .5);
  c.twist = t < .26 ? 3 : 3 * spring(land, 2.2, 7);
  return c;
}

interface PresetRow { travel: number; ease: EaseName; fadeIn: number; card: [number, number]; hopEase: number; listening: number; acting: number; arriving: number; tuck: number }
export const presetTable: Record<string, PresetRow> = {
  r4: { travel: .9, ease: 'outCubic', fadeIn: .15, card: [.95, 1.25], hopEase: .6, listening: 2.4, acting: .8, arriving: 1.25, tuck: 0 },
  snap: { travel: .45, ease: 'outQuart', fadeIn: .08, card: [.42, .62], hopEase: .3, listening: 2.4, acting: .55, arriving: 1.1, tuck: .4 },
  snapper: { travel: .3, ease: 'outQuart', fadeIn: .06, card: [.28, .45], hopEase: .22, listening: 2.4, acting: .45, arriving: .8, tuck: .22 },
  slowTuck: { travel: .9, ease: 'outCubic', fadeIn: .15, card: [.95, 1.25], hopEase: .6, listening: 2.4, acting: .8, arriving: 1.45, tuck: .3 },
  seal: { travel: .26, ease: 'inOutCubic', fadeIn: 0, card: [.9, 1.02], hopEase: .16, listening: 1.6, acting: .5, arriving: .6, tuck: 0 },
};

export interface Timings {
  preset: string; r4: boolean; travel: number; easeName: EaseName; ease: (x: number) => number; fadeIn: number; card: [number, number]; hopEase: number;
  dur: Record<State, number>; tuck: number;
  idleSteps: number; ringFloor: number; actBandEnd: number; actTuckStart: number;
  arriveBlink: 'none' | 'single' | 'double'; blinkDelay: number; blinkDur: number; blinkGap: number;
  idleTurn: number; listenDepth: number; actPunch: number; actTurn: number; arriveShrink: number;
}

export function resolveMotion(a: MotionAttrs): Timings {
  const P = presetTable[a.preset] ?? presetTable.snap, r4 = a.preset !== 'seal';
  const travel = a.travel ?? P.travel, easeName = a.ease ?? P.ease;
  if (!r4) return {
    preset: a.preset, r4, travel: P.travel, easeName: P.ease, ease: eases[P.ease], fadeIn: 0, card: P.card, hopEase: P.hopEase, dur: { ...sealDuration }, tuck: 0,
    idleSteps: 4, ringFloor: .55, actBandEnd: .85, actTuckStart: .5, arriveBlink: 'none', blinkDelay: .05, blinkDur: .06, blinkGap: .04,
    idleTurn: 1, listenDepth: 1, actPunch: 1, actTurn: 1, arriveShrink: .4,
  };
  return {
    preset: a.preset, r4, travel, easeName, ease: eases[easeName], fadeIn: a.fadeIn ?? P.fadeIn, card: [a.cardIn ?? P.card[0], a.cardOut ?? P.card[1]], hopEase: a.idleStep ?? P.hopEase,
    dur: { idle: a.idlePeriod, listening: a.breathe ?? P.listening, acting: a.acting ?? P.acting, arriving: a.arriving ?? P.arriving + (travel - P.travel) },
    tuck: a.tuck ?? P.tuck, idleSteps: a.idleSteps, ringFloor: a.ringFloor, actBandEnd: a.actBandEnd, actTuckStart: a.actTuckStart,
    arriveBlink: a.arriveBlink, blinkDelay: a.blinkDelay, blinkDur: a.blinkDur, blinkGap: a.blinkGap,
    idleTurn: a.idleTurn, listenDepth: a.listenDepth, actPunch: a.actPunch, actTurn: a.actTurn, arriveShrink: a.arriveShrink,
  };
}

/** What the tails layer asks of the channels. */
export interface TailRule { moving: boolean; tuck: number; hold: number }
export const noTails: TailRule = { moving: false, tuck: 0, hold: .2 };

export function channelsFor(state: State, t: number, look: SealLook, reduced: boolean, m: Timings, rule: TailRule, foil: boolean): Ch {
  if (!m.r4) return sealChannels(state, t, look, reduced);
  const c = rest(), tucks = rule.moving && rule.tuck > 0, tuck = rule.tuck;
  if (tucks) c.ribbon = 0;
  if (state === 'idle') {
    const period = m.dur.idle * look.tempo; t = mod(t, period);
    if (reduced) return c;
    const stepsN = m.idleSteps, segLen = period / stepsN, k = Math.floor(t / segLen);
    c.hop = (k + m.ease(seg(t - k * segLen, 0, m.hopEase))) / stepsN * m.idleTurn;
    c.tick = Math.floor(t * 6);
    return c;
  }
  if (state === 'listening') {
    const period = m.dur.listening * look.tempo; t = mod(t, period);
    const pulse = (reduced ? .5 : .5 - .5 * Math.cos(2 * Math.PI * t / period)) * m.listenDepth;
    c.lit = 1; c.ring = m.ringFloor + (1 - m.ringFloor) * pulse; c.pulse = pulse; c.lift = 2;
    return c;
  }
  const A = m.dur.acting;
  if (state === 'acting') {
    if (reduced) { if (t < A) { c.burstGain = .6 * m.actPunch; c.band = .5; c.bandGain = .6 * m.actPunch; } return c; }
    const up = m.ease(seg(t, 0, A * .3)), down = 1 - io(seg(t, A * .35, A));
    c.burstGain = up * down * m.actPunch; c.spin = 1.6 * m.actTurn * m.ease(seg(t, .04, A * .75));
    c.band = lerp(-.35, 1.35, io(seg(t, 0, A * m.actBandEnd))); c.bandGain = up * down * m.actPunch;
    if (tucks) c.ribbon = m.ease(seg(t, 0, A * .2)) * (1 - io(seg(t, A * m.actTuckStart, A)));
    if (foil) c.sheen = lerp(-.4, 1.4, io(seg(t, 0, A)));
    c.tick = Math.floor(t * 30);
    return c;
  }
  if (reduced) { c.ribbon = tucks ? 0 : 1; if (t < .8) c.lit = .6; return c; }
  const T = m.travel, k = m.ease(seg(t, 0, T));
  c.travel = k; c.pop = -m.arriveShrink * (1 - k); c.fade = seg(t, 0, m.fadeIn);
  c.trail = t < T + .15 ? 1 : 0; c.scramble = 1 - m.ease(seg(t, m.fadeIn, T + .15));
  c.lit = .6 * (1 - io(seg(t, T, m.dur.arriving)));
  if (tucks) c.ribbon = 1 - io(seg(t, T + rule.hold, T + rule.hold + tuck));
  if (m.arriveBlink !== 'none') {
    const b1 = T + m.blinkDelay, b2 = b1 + m.blinkDur + m.blinkGap;
    if ((t >= b1 && t < b1 + m.blinkDur) || (m.arriveBlink === 'double' && t >= b2 && t < b2 + m.blinkDur)) c.symbolOn = false;
  }
  if (foil) c.sheen = t < T ? -1 : lerp(-.4, 1.4, io(seg(t, T, T + .3)));
  c.tick = Math.floor(t * 30);
  return c;
}

/** Card unfold 0..1 at `t` s into arriving. */
export function cardProgress(m: Timings, lag: number, span: number | null, t: number): number {
  const a = m.card[0] + lag, b = span === null ? m.card[1] + lag : a + span;
  return clamp01((t - a) / Math.max(1e-6, b - a));
}
