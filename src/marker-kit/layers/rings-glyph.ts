// Ring forms drawn in characters: glyph corona, ASCII rose I and II, braille rose and ring text.
import type { Rgb } from '../base';
import type { Raster } from '../engine';
import { glyphScaleFor } from '../engine';
import type { LayerInst } from '../layer';
import { hash, mix, noisy, ramp, rgbCss } from '../util';
import type { RingCtx } from './rings-petals';

interface Slot { a: number; r: number; k: number }
const P = Math.PI;

export function createCorona(R: Raster, c: RingCtx): LayerInst {
  const { a } = c, s = R.size, k = glyphScaleFor(s, true, a.glyphScale), dpr = R.dpr, cw = 4 * k / dpr, chh = 6 * k / dpr, rings = Math.min(a.rings, s <= 20 ? 1 : 2), pal = R.pal;
  const off = a.gap, slots: Slot[] = [];
  for (let ring = 0; ring < rings; ring++) {
    const r0 = s / 2 + .6 + (ring + .5) * chh * .95;
    const nSlots = Math.max(8, Math.floor(2 * P * (r0 + s * .03) / (cw * 1.15)));
    for (let j = 0; j < nSlots; j++) {
      const an = (j + (ring % 2) * .5) / nSlots * 2 * P;
      slots.push({ a: an, r: R.edgeR(an) + .5 + off + (ring + .5) * chh * .95, k: ring });
    }
  }
  return {
    paint(R) {
      const ch = R.ch, gw = 3 * k, gh = 5 * k, seed = R.look.seed, sc = 1 + ch.pop, listening = ch.lit > .5 && ch.ring > 0;
      for (const [j, sl] of slots.entries()) {
        const f = R.flareAt(sl.a, ch) / R.maxFlare;
        let lvl = (off > 0 ? .5 : .3) + f * .9 - sl.k * .4;
        const out = ch.burst * ch.burstGain * (1.2 + .6 * hash(j, 1, seed));
        lvl += ch.burstGain * .9 * (1 - ch.burst * .6);
        if (listening) lvl = (j + sl.k) % 2 === 0 ? .35 + .4 * ch.pulse : .12 + .3 * ch.pulse;
        if (lvl < .16) continue;
        const shimmer = hash(j, ch.tick, seed) < .15 ? 1 : 0;
        const idx = Math.min(ramp.length - 1, Math.max(1, Math.round(lvl * 6.2) + shimmer));
        let chr = ramp[idx];
        if (ch.scramble > .02 && hash(j, ch.tick, 3) < ch.scramble * .7) chr = noisy[Math.floor(hash(j, ch.tick, 9) * noisy.length)];
        const r = (sl.r + out * 3) * sc;
        const X = Math.round(R.cx + Math.cos(sl.a) * r * dpr - gw / 2), Y = Math.round(R.cy + Math.sin(sl.a) * r * dpr - gh / 2);
        const tone = sl.k === 0 ? (lvl > .9 ? pal.ink2 : mix(pal.ink2, pal.accent, .35)) : pal.accent;
        R.glyph(chr, X, Y, k, tone);
      }
    },
  };
}

const orient = (an: number, r: number, dr: number) => {
  const tx = dr * Math.cos(an) - r * Math.sin(an), ty = dr * Math.sin(an) + r * Math.cos(an), deg = ((Math.atan2(ty, tx) * 180 / P) % 180 + 180) % 180;
  return deg < 22.5 || deg >= 157.5 ? '-' : deg < 67.5 ? '\\' : deg < 112.5 ? '|' : '/';
};

export function createRose1(R: Raster, c: RingCtx): LayerInst {
  const { a, n, rph } = c, s = R.size, k = glyphScaleFor(s, true, a.glyphScale), dpr = R.dpr, cw = 4 * k / dpr, chh = 6 * k / dpr, rings = Math.min(a.rings, s <= 20 ? 1 : 2), pal = R.pal;
  const slots: Slot[] = [];
  for (let ring = 0; ring < rings; ring++) {
    const r0 = s / 2 + 1 + (ring + .5) * chh, nSlots = Math.floor(2 * P * r0 / (cw * 1.05));
    for (let j = 0; j < nSlots; j++) { const an = j / nSlots * 2 * P; slots.push({ a: an, r: R.edgeR(an) + .8 + (ring + .5) * chh * .9, k: ring }); }
  }
  return {
    paint(R) {
      const ch = R.ch, gw = 3 * k, gh = 5 * k, big = s >= 30, listening = ch.lit > .5 && ch.ring > 0, sc = 1 + ch.pop;
      for (const [j, sl] of slots.entries()) {
        if (ch.trail > 0 && sl.a / (2 * P) > 1 - ch.scramble) continue;
        const phi = rph + (sl.k ? P / n : 0) + (sl.k ? -1 : 1) * ch.hop * 2 * P / n + ch.spin * .5;
        const amp = (big ? 3.2 : 1.6) * (1 + .5 * ch.burstGain * (1 - .5 * ch.burst)), cc = Math.cos(n * (sl.a - phi));
        if (sl.k === 1 && cc < -.2) continue;
        const r = (sl.r + amp * (.5 + .5 * cc)) * sc, dr = -amp * .5 * n * Math.sin(n * (sl.a - phi));
        let chr = cc > .93 ? (sl.k ? 'o' : '*') : orient(sl.a, r, dr);
        if (listening && cc <= .93) chr = ch.pulse > .5 ? ':' : '.';
        if (ch.trail <= 0 && ch.scramble > .02 && hash(j, ch.tick, 3) < ch.scramble * .6) chr = noisy[Math.floor(hash(j, ch.tick, 9) * noisy.length)];
        const X = Math.round(R.cx + Math.cos(sl.a) * r * dpr - gw / 2), Y = Math.round(R.cy + Math.sin(sl.a) * r * dpr - gh / 2);
        R.glyph(chr, X, Y, k, sl.k ? pal.accent : cc > .93 ? mix(pal.ink2, [255, 255, 255], R.scheme === 'dark' ? .3 : 0) : pal.ink2);
      }
    },
  };
}

export function createRose2(R: Raster, c: RingCtx, braille: boolean): LayerInst {
  const { a, n, n2, rph } = c, s = R.size, big = s >= 30, k = glyphScaleFor(s, true, a.glyphScale), dpr = R.dpr, cw = 4 * k / dpr, chh = 6 * k / dpr, pal = R.pal;
  const nB = a.secondFold ? n2 : n, slots: Slot[] = [];
  const ringSlots = (kk: number, gap: number, spacing: number) => { const r0 = s / 2 + gap, m = Math.floor(2 * P * r0 / (cw * spacing)); for (let j = 0; j < m; j++) { const an = j / m * 2 * P; slots.push({ a: an, r: R.edgeR(an) + gap, k: kk }); } };
  if (big && a.frame) ringSlots(0, .6 + chh * .5, 1.1);
  ringSlots(1, .8 + (big ? chh * 1.35 : chh * .5), 1);

  function rose(R: Raster, sparksOnly: boolean) {
    const ch = R.ch, gw = 3 * k, gh = 5 * k, listening = ch.lit > .5 && ch.ring > 0, sc = 1 + ch.pop;
    const ampA = (big ? 3.4 : 1.4) * (1 + .5 * ch.burstGain * (1 - .5 * ch.burst)), ampB = ampA * .6;
    const phiA = rph - (ch.hop * 2 + ch.spin / 1.6) * P / n, phiB = phiA + P / nB;
    const put = (chr: string, an: number, r: number, tone: Rgb) => R.glyph(chr, Math.round(R.cx + Math.cos(an) * r * dpr - gw / 2), Math.round(R.cy + Math.sin(an) * r * dpr - gh / 2), k, tone);
    const bright = mix(pal.ink2, [255, 255, 255], R.scheme === 'dark' ? .3 : 0);
    for (const [j, sl] of slots.entries()) {
      if (ch.trail > 0 && sl.a / (2 * P) > 1 - ch.scramble) continue;
      const ripple = R.state === 'acting' && !R.reduced && R.time > .05 + .07 * sl.k && R.time < .22 + .07 * sl.k && hash(j, ch.tick, 3) < .7;
      const noise = () => noisy[Math.floor(hash(j, ch.tick, 9) * noisy.length)];
      if (sl.k === 0) { if (!sparksOnly) put(ripple ? noise() : orient(sl.a, sl.r, 0), sl.a, sl.r * sc, pal.ink1); continue; }
      const cA = Math.cos(n * (sl.a - phiA)), cB = Math.cos(nB * (sl.a - phiB));
      const rA = (sl.r - (sparksOnly ? 2.5 : 0) + ampA * (.5 + .5 * cA)) * sc + 2 * ch.burst * ch.burstGain;
      const tipA = cA > .93;
      if (!sparksOnly || tipA) {
        let chr = tipA ? (listening && ch.pulse < .5 ? '+' : '*') : orient(sl.a, rA, -ampA * .5 * n * Math.sin(n * (sl.a - phiA)));
        if (ripple) chr = noise();
        put(chr, sl.a, rA, tipA ? bright : pal.ink2);
      }
      if (!sparksOnly && cB > -.1) {
        const rB = (sl.r + (big ? .4 : 0) + ampB * (.5 + .5 * cB)) * sc;
        put(ripple ? noise() : cB > .93 ? 'o' : orient(sl.a, rB, -ampB * .5 * nB * Math.sin(nB * (sl.a - phiB))), sl.a, rB, pal.accent);
      }
      if (big && a.sparks && cA > .985) put(hash(j, ch.tick >> 2, 5) < .5 ? "'" : '.', sl.a, rA + chh * 1.1, pal.accent);
    }
  }

  function brailleFill(R: Raster) {
    const { W, H } = R, ch = R.ch;
    const ampA = (big ? 3.4 : 1.4) * (1 + .5 * ch.burstGain * (1 - .5 * ch.burst)), phiA = rph - (ch.hop * 2 + ch.spin / 1.6) * P / n;
    const base = .8 + 6 * k / dpr * (big ? 1.35 : .5), sc = 1 + ch.pop, listening = ch.lit > .5 && ch.ring > 0;
    for (let y = 0; y < H; y += 2) for (let x = (y >> 1) & 1; x < W; x += 2) {
      const [lx, ly, d] = R.local(x, y, ch); if (d <= .6) continue;
      const an = Math.atan2(ly, lx); if (ch.trail > 0 && ((an + 2 * P) % (2 * P)) / (2 * P) > 1 - ch.scramble) continue;
      const cc = Math.cos(n * (an - phiA)), top = (base + ampA * (.5 + .5 * cc)) * sc - .6;
      if (d > top || cc < -.3) continue;
      const dens = (.25 + .55 * (d / top) * (.5 + .5 * cc)) * (listening ? .7 + .5 * ch.pulse : 1);
      if (dens > R.thr(x, y)) R.put(y * W + x, cc > .6 ? pal.ink2 : pal.accent, .85, true);
    }
  }
  return { paint(R) { rose(R, a.sparksOnly && !braille); if (braille) brailleFill(R); } };
}

export function createRingText(R: Raster, c: RingCtx): LayerInst {
  const { a, rph } = c, s = R.size, big = s >= 30, pal = R.pal;
  const word = (a.text ?? (R.kind === 'claude' ? 'claude·code·' : R.kind === 'codex' ? 'codex·' : R.kind.replace(/^other:/, '') + '·')).toUpperCase();
  const all: [number, number, number][] = big ? [[s / 2 + 3, 4.6, 1], [s / 2 + 7.6, 4.6, -1]] : [[s / 2 + 2.6, 3.6, 1]];
  const rings = all.slice(0, Math.min(a.rings, all.length));
  return {
    overlay(R, ctx) {
      const dpr = R.dpr, ch = R.ch, listening = ch.lit > .5 && ch.ring > 0;
      ctx.save(); ctx.scale(dpr, dpr); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [j, [r0, fs, dir]] of rings.entries()) {
        ctx.font = `700 ${fs}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
        const r = r0 * (1 + ch.pop) + 1.5 * ch.burst * ch.burstGain, adv = fs * .62, count = Math.floor(2 * P * r / adv);
        const rot = rph * (j + 1) + dir * (ch.hop * 2 * P / 12 + ch.spin * .6), reveal = ch.trail > 0 ? 1 - ch.scramble : 1;
        for (let i = 0; i < count * reveal; i++) {
          const an = rot + i * 2 * P / count;
          let chr = word[i % word.length];
          if (ch.scramble > .02 && ch.trail <= 0 && hash(i, ch.tick, j) < ch.scramble * .6) chr = noisy[Math.floor(hash(i, ch.tick, 9) * noisy.length)];
          ctx.save(); ctx.translate(R.cx / dpr + Math.cos(an) * r, R.cy / dpr + Math.sin(an) * r); ctx.rotate(an + P / 2);
          ctx.fillStyle = rgbCss(j ? pal.accent : pal.ink2, listening ? .55 + .45 * ch.pulse : 1);
          ctx.fillText(chr, 0, 0); ctx.restore();
        }
      }
      ctx.restore();
    },
  };
}
