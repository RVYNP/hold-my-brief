// Ring forms that pattern the face itself: compass, Hankin star, chord rosette, guilloché (+ its lace border).
import type { Raster } from '../engine';
import type { Ch } from '../motion';
import type { LayerInst } from '../layer';
import { backOut, mix, seg } from '../util';
import type { RingCtx } from './rings-petals';

const ground = (R: Raster, th: number, ch: Ch) => ch.lit > 0 && th < ch.lit * .85 ? R.pal.ink1 : R.pal.base;

export function createCompass(R: Raster, c: RingCtx): LayerInst {
  const { a, n, rph } = c, s = R.size, big = s >= 30, Rr = s / 2 * .96, step = 2 * Math.PI / n, pal = R.pal;
  return {
    prepare(R) {
      R.faceTone = (lx, ly, d, th, keep, ch) => {
        const g = ground(R, th, ch);
        if (!keep) return g;
        if (d > -.9 && d <= -.35) return pal.ink2;
        const rot = rph + ch.hop * step + ch.spin / 1.6 * step + ch.twist * .12, lw = a.lineWidth / R.dpr;
        let count = 0, cut = false;
        for (let ring = 0; ring < (big ? 2 : 1); ring++) for (let i = 0; i < n; i++) {
          const grow = ch.trail > 0 ? backOut(seg(1 - ch.scramble, (i / n) * .55, (i / n) * .55 + .45), 1.6) : 1;
          const an = rot + i * step + ring * step / 2, cc = (ring ? .78 : .5) * Rr, rad = (ring ? .34 : .5) * Rr * grow;
          const dd = Math.hypot(lx - cc * Math.cos(an), ly - cc * Math.sin(an)) - rad;
          if (dd < 0) count++; if (Math.abs(dd) < lw && grow > .02) cut = true;
        }
        if (cut) return mix(pal.base, pal.line, .55);
        const tones = [g, pal.accent, pal.ink2, g, pal.accent, pal.ink2];
        return tones[Math.min(tones.length - 1, (count + (ch.pulse > .5 ? 1 : 0)) % tones.length)];
      };
    },
  };
}

export function createHankin(R: Raster, c: RingCtx): LayerInst {
  const { a, n, rph } = c, s = R.size, P = Math.PI, pal = R.pal;
  const starIn = (lx: number, ly: number, rTip: number, ratio: number, rot: number, nn: number): number => {
    const step = 2 * P / nn, an = Math.atan2(ly, lx) - rot, r = Math.hypot(lx, ly);
    const al = Math.abs(((an % step) + step) % step - step / 2) - step / 2;
    const px = r * Math.cos(al), py = Math.abs(r * Math.sin(al));
    const ix = rTip * ratio * Math.cos(step / 2), iy = rTip * ratio * Math.sin(step / 2), ex = ix - rTip, ey = iy;
    return ((px - rTip) * ey - py * ex) / Math.hypot(ex, ey);
  };
  return {
    prepare(R) {
      R.faceTone = (lx, ly, d, th, keep, ch) => {
        const g = ground(R, th, ch);
        if (!keep) return g;
        if (d > -.9 && d <= -.35) return pal.ink2;
        const breathe = a.ratio + .08 * Math.sin(2 * P * ch.hop * 2), pinch = .14 * ch.burstGain * (1 - ch.burst * .5);
        const rot = rph + ch.spin / 1.6 * P / n + ch.twist * .1, lw = a.lineWidth / R.dpr;
        const stars: [number, number, number][] = [[s * .5, breathe - pinch, rot], [s * .34, breathe + .06 - pinch, rot + P / n], [s * .19, breathe + .1, rot]];
        let count = 0, cut = false;
        for (const [j, [rt, ratio, ro]] of stars.entries()) {
          const gr = ch.trail > 0 ? backOut(seg(1 - ch.scramble, j * .2, j * .2 + .5), 1.8) : 1;
          if (gr < .02) continue;
          const e = starIn(lx, ly, rt * gr, ratio, ro, n);
          if (e < 0) count++;
          if (Math.abs(e) < lw) cut = true;
        }
        if (cut) return mix(pal.base, pal.line, .55);
        const tones = [g, pal.ink2, pal.accent, pal.ink1];
        return tones[(count + (ch.pulse > .5 ? 1 : 0)) % tones.length];
      };
    },
  };
}

export function createChord(R: Raster, c: RingCtx): LayerInst {
  const { a, n, rph } = c, s = R.size, N = a.chordPoints * n, P = Math.PI, Rr = s * .47, pal = R.pal;
  return {
    prepare(R) {
      R.faceTone = (lx, ly, d, th, keep, ch) => {
        const g = ground(R, th, ch), lw = a.lineWidth / R.dpr;
        if (!keep) return g;
        if (d > -.9 && d <= -.35) return pal.ink2;
        const kk = Math.round(N * a.chordSkip) + (R.state === 'acting' && !R.reduced && R.time > .05 && R.time < .3 ? 1 : 0);
        const rot = rph + ch.hop * 2 * P / N * 2, reveal = ch.trail > 0 ? 1 - ch.scramble : 1;
        let hits = 0;
        for (let i = 0; i < N * reveal; i++) {
          const a0 = rot + i * 2 * P / N, a1 = rot + (i + kk) * 2 * P / N;
          const x0 = Rr * Math.cos(a0), y0 = Rr * Math.sin(a0), ex = Rr * Math.cos(a1) - x0, ey = Rr * Math.sin(a1) - y0, L = ex * ex + ey * ey;
          const t = Math.max(0, Math.min(1, ((lx - x0) * ex + (ly - y0) * ey) / L));
          if (Math.hypot(lx - x0 - t * ex, ly - y0 - t * ey) < lw) hits++;
        }
        if (!hits) return g;
        return hits > 1 || ch.pulse > .5 ? pal.accent : pal.ink2;
      };
    },
  };
}

export function createGuilloche(R: Raster, c: RingCtx): LayerInst {
  const { a, n, rph } = c, s = R.size, big = s >= 30, pal = R.pal;
  const gl = (lx: number, ly: number, ch: Ch, extra = 0): [boolean, boolean] => {
    const r = Math.hypot(lx, ly), an = Math.atan2(ly, lx), nn = n + extra;
    if (ch.trail > 0 && (an + Math.PI) / (2 * Math.PI) > 1 - ch.scramble) return [false, false];
    const sp = big ? 2.3 : 1.6, lw = a.lineWidth / R.dpr, amp = (a.amplitude ?? (big ? 1.6 : .9)) * (1 + .9 * ch.burstGain * (1 - .5 * ch.burst) + .25 * ch.pulse);
    const phi = rph + ch.hop * 2 * Math.PI / nn + ch.spin * .5;
    const v1 = (r - amp * Math.sin(nn * an + phi)) / sp, v2 = (r - amp * Math.sin(nn * an - phi + Math.PI)) / sp;
    return [Math.abs(v1 - Math.round(v1)) * sp < lw, Math.abs(v2 - Math.round(v2)) * sp < lw];
  };
  return {
    prepare(R) {
      R.faceTone = (lx, ly, d, th, keep, ch) => {
        const g = ch.lit > 0 && th < ch.lit * .85 ? pal.ink1 : pal.base;
        if (!keep) return g;
        if (d > -.9 && d <= -.35) return pal.ink2;
        const [a1, a2] = gl(lx, ly, ch);
        return a1 ? pal.ink2 : a2 ? pal.accent : g;
      };
    },
    paint(R) {
      if (!a.lace) return;
      const { W, H } = R, ch = R.ch, band = big ? 3.4 : 1.8;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const [lx, ly, d] = R.local(x, y, ch); if (d <= 0 || d > band + .5) continue;
        const an = Math.atan2(ly, lx), edge = band * (.72 + .28 * Math.cos(2 * n * an + rph + ch.spin)) * (ch.trail > 0 ? 1 - ch.scramble * .8 : 1);
        if (d > edge) continue;
        const [a1, a2] = gl(lx, ly, ch, n);
        if (edge - d < .5 / R.dpr * 1.2) R.put(y * W + x, pal.accent);
        else if (a1 || a2) R.put(y * W + x, a1 ? pal.ink2 : pal.accent);
      }
    },
  };
}
