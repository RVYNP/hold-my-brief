// Ring forms drawn as filled shapes round the face: pleated / rounded / lancet / petals II, petals, rose window and rim stroke.
import { fromOklch, toOklch, type Rgb } from '../base';
import type { RingAttrs } from '../attrs';
import type { Raster } from '../engine';
import { glyphScaleFor } from '../engine';
import type { LayerInst } from '../layer';
import { backOut, easeOut3, io, mix, mod, seg, spring } from '../util';

export interface RingCtx { a: RingAttrs; n: number; n2: number; rph: number }
export type PetalStyle = 'pleat' | 'round' | 'lancet' | 'legacy';

interface Ring { n: number; h: number; pw: number; tone: Rgb; tip: Rgb; off: number; dir: number; shape: 'pow' | 'lance' | 'pleat' }

export function createPetals2(R: Raster, c: RingCtx, st: PetalStyle): LayerInst {
  const { a, n, n2, rph } = c, P = Math.PI, s = R.size, big = s >= 30, dpr = R.dpr, pal = R.pal;
  const effReach = !big && a.smallReach !== null ? a.smallReach : a.reach;
  let A = pal.accent, I1 = pal.ink1, I2 = pal.ink2;
  if (a.tonePolarity === 'brighter' && R.scheme === 'light') {
    const [L, C, H] = toOklch(pal.mark), step = a.toneStep ?? .05;
    I1 = fromOklch([Math.min(.95, L + step), C, H]);
    I2 = fromOklch([Math.min(.95, L + 2 * step), C, H]);
    const [, , Hacc] = toOklch(pal.accent);
    const tipH = Number.isFinite(Hacc) ? H + Math.max(-.6, Math.min(.6, Hacc - H)) : H + R.look.tabSide * .52;
    A = fromOklch([Math.min(.92, L + 2 * step - .02), Math.max(C, .16), tipH]);
  }
  const nIn = a.secondFold ? n2 : n, half = P / nIn;
  const ring = (nn: number, h: number, pw: number, tone: Rgb, tip: Rgb, off: number, dir: number, shape: Ring['shape'] = 'pow'): Ring => ({ n: nn, h, pw, tone, tip, off, dir, shape });
  const pleatN = a.pleats * n;
  let list: Ring[] = st === 'round'
    ? big ? [ring(2 * n, 7.5, 1.1, A, I2, 0, 1), ring(n, 6.2, .35, I2, A, 0, -1), ring(nIn, 3.2, .5, I1, I2, half, 1)] : [ring(n, 3.6, .45, A, I2, 0, -1), ring(nIn, 2, .5, I2, A, half, 1)]
    : st === 'lancet'
      ? big ? [ring(2 * n, 8, .8, A, I2, 0, 1, 'lance'), ring(n, 6.4, .7, I2, A, 0, -1, 'lance'), ring(nIn, 3, .7, I1, I2, half, 1, 'lance')] : [ring(n, 3.8, .7, A, I2, 0, -1, 'lance'), ring(nIn, 2, .7, I2, A, half, 1, 'lance')]
      : st === 'pleat'
        ? big ? [ring(pleatN, 6.5, 1, I2, A, 0, 1, 'pleat'), ring(nIn, 2.6, .5, I1, I2, half, -1)] : [ring(Math.max(1, Math.round(pleatN / 2)), 3.2, 1, I2, A, 0, 1, 'pleat')]
        : big ? [ring(2 * n, 8.5, 1.4, A, I2, 0, 1), ring(n, 6.6, .45, I2, A, 0, -1), ring(nIn, 3.4, .7, I1, I2, half, 1)] : [ring(n, 3.4, .7, A, I2, 0, -1), ring(nIn, 1.9, .8, I2, A, half, 1)];
  list = list.slice(0, Math.max(1, a.rings));
  for (const r of list) { r.h *= effReach; if (!a.counterTurn) r.dir = 1; }
  const profile = (r: Ring, del: number) => r.shape === 'lance' ? Math.max(0, 1 - Math.abs(del) * r.n / P) ** (r.pw * a.softness)
    : r.shape === 'pleat' ? (1 - a.depth) + a.depth * Math.abs(Math.cos(r.n * del / 2)) : Math.abs(Math.cos(r.n * del / 2)) ** (r.pw * a.softness);
  const tuneEdge = (tone: Rgb) => a.edge === 'line' ? pal.line : a.edge === 'soft' ? mix(tone, pal.line, .5) : tone;

  return {
    paint(R) {
      const { W, H } = R, ch = R.ch, listening = ch.lit > .5 && ch.ring > 0, acting = R.state === 'acting' && !R.reduced, r4 = R.r4;
      const phis = list.map(r => rph + r.off + r.dir * (ch.hop * 2 + ch.spin / 1.6) * P / n);
      const actK = R.timings.dur.acting / .8;
      const originRad = a.sweepOriginDeg * P / 180;
      const customSweep = a.sweepMode !== 'phase' || a.bloomStaggerMs !== null;
      const staggerS = a.bloomStaggerMs !== null ? a.bloomStaggerMs / 1000 : .012 * actK;
      const grow = (j: number, k: number, nj: number) => {
        let g = 1;
        if (acting && r4) {
          let tk: number;
          if (!customSweep) tk = R.time - (.02 + k * .012 + j * .04) * actK;
          else {
            let order = k;
            if (a.sweepMode !== 'phase') {
              const cwDist = mod(phis[j] + k * 2 * P / nj - originRad, 2 * P) / (2 * P);
              order = a.sweepMode === 'screen-cw' ? cwDist * nj : a.sweepMode === 'screen-ccw' ? (1 - cwDist) * nj : Math.min(cwDist, 1 - cwDist) * nj;
            }
            tk = R.time - (.02 * actK + order * staggerS + j * .04 * actK);
          }
          g *= 1 + .35 * a.bloom * easeOut3(seg(tk, 0, .22 * actK)) * (1 - io(seg(tk, .25 * actK, .65 * actK)));
        }
        else if (acting) { const tk = R.time - .04 - k * .018 - j * .03; g *= 1 + (tk > 0 ? .55 * a.bloom * spring(tk, 4.2, 9) * Math.min(1, tk / .03) : 0); }
        else g *= 1 + .45 * a.bloom * ch.burstGain * (1 - .5 * ch.burst);
        if (listening) g *= 1 + (j === Math.max(0, list.length - 2) ? a.listenBreath : .08) * ch.pulse;
        if (ch.trail > 0) { const a0 = j * .16 + k / nj * .12, u = seg(1 - ch.scramble, a0, a0 + .45); g *= r4 ? easeOut3(u) : backOut(u, 2); }
        return g;
      };
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const [lx, ly, d] = R.local(x, y, ch); if (d <= -.5 || d > 14 * Math.max(1, effReach)) continue;
        const an = Math.atan2(ly, lx), th = R.thr(x, y);
        for (let j = list.length - 1; j >= 0; j--) {
          const Rg = list[j], xr = Rg.n * (an - phis[j]) / (2 * P), kk = Math.round(xr), k = ((kk % Rg.n) + Rg.n) % Rg.n, del = (xr - kk) * 2 * P / Rg.n;
          const edge = Rg.h * grow(j, k, Rg.n) * profile(Rg, del);
          if (d >= edge) continue;
          const frac = Math.max(0, d) / Math.max(edge, .01);
          let tone = frac > .5 && (frac - .5) * 2 > th ? Rg.tip : Rg.tone;
          if (Rg.shape === 'pleat') {
            tone = k % 2 ? (a.pleatTone === 'ink1' ? I1 : mix(Rg.tone, pal.line, .35)) : Rg.tone;
            if (a.tipStart === .72) { if (frac > .72 && (frac - .72) * 3.5 > th) tone = Rg.tip; }
            else if (frac > a.tipStart && (frac - a.tipStart) / Math.max(.05, 1 - a.tipStart) > th) tone = Rg.tip;
          }
          else if (a.veins && big && Rg.n === n && Math.abs(del) * (s / 2 + Math.max(d, 0)) < .6 / dpr && frac > .15 && frac < .85) tone = mix(tone, pal.line, .45);
          if (a.edge !== 'none' && edge - d < 1.1 / dpr) tone = tuneEdge(tone);
          R.put(y * W + x, tone);
          break;
        }
      }
      if (!big || st === 'pleat' || !a.dotRing || list.length < 2) return;
      const Rg = list[1];
      for (let k = 0; k < n; k++) {
        const an = phis[1] + (k + .5) * 2 * P / n, r = (R.edgeR(an) + Rg.h * .62 * (listening ? 1 + .25 * ch.pulse : 1)) * (1 + ch.pop);
        if (ch.trail > 0 && seg(1 - ch.scramble, .3, .7) < 1) continue;
        const X = Math.round(R.cx + Math.cos(an) * r * dpr) - 1, Y = Math.round(R.cy + Math.sin(an) * r * dpr) - 1;
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) R.put((Y + j) * W + X + i, I2);
      }
    },
  };
}

export function createPetals1(R: Raster, c: RingCtx): LayerInst {
  const { a, n, rph } = c, big = R.size >= 30, layers = Math.min(a.rings, big ? 3 : 2), pal = R.pal;
  const effReach = !big && a.smallReach !== null ? a.smallReach : a.reach;
  const reach = (big ? [6.2, 4.2, 2.4] : [3.2, 1.8]).map(r => r * effReach), tones = [pal.accent, pal.ink2, pal.ink1];
  return {
    paint(R) {
      const { W, H, dpr } = R, ch = R.ch, listening = ch.lit > .5 && ch.ring > 0;
      const h = reach.slice(0, layers).map((r, j) => r * (1 + .45 * a.bloom * ch.burstGain * (1 - .5 * ch.burst)) * (listening && j === 0 ? 1 + .3 * ch.pulse : 1)
        * (ch.trail > 0 ? backOut(seg(1 - ch.scramble, j * .18, j * .18 + .5), 2) : 1));
      const phi = h.map((_, j) => rph + j * Math.PI / n + (a.counterTurn && j % 2 ? -1 : 1) * (ch.hop * 2 + ch.spin / 1.6) * Math.PI / n);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const [lx, ly, d] = R.local(x, y, ch); if (d <= -.5) continue;
        const an = Math.atan2(ly, lx);
        for (let j = layers - 1; j >= 0; j--) {
          const edge = h[j] * Math.abs(Math.cos(n * (an - phi[j]) / 2)) ** .7;
          if (d >= edge) continue;
          const th = R.thr(x, y), frac = Math.max(0, d) / Math.max(edge, .01);
          let tone = a.edge !== 'none' && edge - d < 1.1 / dpr ? pal.line : tones[j];
          if (tone !== pal.line && frac > .55 && (frac - .55) * 2.2 > th) tone = j === 0 ? pal.ink2 : pal.accent;
          R.put(y * W + x, tone);
          break;
        }
      }
    },
  };
}

export function createOculi(R: Raster, c: RingCtx): LayerInst {
  const { a, n, rph } = c, s = R.size, m = a.oculi * n, sn = Math.sin(Math.PI / m), P = Math.PI, pal = R.pal;
  const rIn = s / 2 * 1.04 + .3, rho = Math.min(s * .2, rIn * sn / (1 - sn)) * a.reach, rc = rIn + rho;
  return {
    paint(R) {
      const { W, H, dpr } = R, ch = R.ch, rot = rph + ch.hop * P / n + ch.spin / 1.6 * P / n;
      const acting = R.state === 'acting' && !R.reduced, listening = ch.lit > .5 && ch.ring > 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const [lx, ly, d] = R.local(x, y, ch); if (d <= 0) continue;
        const r = Math.hypot(lx, ly); if (r > rc + rho + 1) continue;
        const an = Math.atan2(ly, lx), xr = m * (an - rot) / (2 * P), k = ((Math.round(xr) % m) + m) % m, ak = rot + k * 2 * P / m;
        const g = ch.trail > 0 ? backOut(seg(1 - ch.scramble, k / m * .55, k / m * .55 + .4), 1.6) : 1;
        const dd = Math.hypot(lx - rc * Math.cos(ak), ly - rc * Math.sin(ak)), rr = rho * g * (1 + .12 * ch.burstGain * (1 - ch.burst));
        if (dd >= rr) continue;
        const flash = acting && Math.abs(R.time - .05 - k * .2 / m) < .05;
        let tone = k % 2 ? pal.accent : pal.ink2;
        if (dd < rr * .38 && (listening ? .4 + .6 * ch.pulse : .7) > R.thr(x, y)) tone = flash ? mix(pal.ink2, [255, 255, 255], .5) : mix(tone, pal.line, .55);
        else if (flash) tone = mix(tone, [255, 255, 255], R.scheme === 'dark' ? .35 : .1);
        if (rr - dd < 1.1 / dpr) tone = pal.line;
        R.put(y * W + x, tone);
      }
    },
  };
}

export function createRim(R: Raster, c: RingCtx): LayerInst {
  const { n, rph } = c, big = R.size >= 30, w = big ? 1.2 : .8, gap = .4, pal = R.pal, gs = glyphScaleFor(R.size, true);
  return {
    paint(R) {
      const { W, H, dpr } = R, ch = R.ch;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const [lx, ly, d] = R.local(x, y, ch); if (d <= gap || d >= gap + w) continue;
        const f = Math.min(1, R.flareAt(Math.atan2(ly, lx), ch) / R.maxFlare), lvl = .5 + .5 * f + .4 * ch.burstGain + .3 * ch.pulse;
        if (lvl > R.thr(x, y)) R.put(y * W + x, pal.ink2);
      }
      if (!big) return;
      const rot = rph + ch.hop * 2 * Math.PI / n - ch.spin * .4, outer = 1.8 + 2 * 6 * gs / dpr * .95 + 1.6;
      for (let i = 0; i < n; i++) {
        const an = rot + i * 2 * Math.PI / n, r = (R.edgeR(an) + outer + 2 * ch.burst * ch.burstGain) * (1 + ch.pop);
        const X = Math.round(R.cx + Math.cos(an) * r * dpr) - 1, Y = Math.round(R.cy + Math.sin(an) * r * dpr) - 1;
        for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) if (X + k >= 0 && Y + j >= 0 && X + k < W && Y + j < H) R.put((Y + j) * W + X + k, i === 0 ? pal.ink2 : pal.accent);
      }
    },
  };
}
