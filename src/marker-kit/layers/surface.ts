// Surface / effects layer: glyph glow, scanlines, and foil sheen.
import { fromOklch, toOklch } from '../base';
import type { SurfaceAttrs } from '../attrs';
import type { Raster } from '../engine';
import type { Ch } from '../motion';
import type { LayerInst } from '../layer';
import { resolveAttrs, type Layer } from '../recipe';
import { clamp01, hash, mix } from '../util';

/** Slight glow: the glyph layer blurred under itself, additive on dark, a tinted halo on light. */
export function glowDraw(ctx: CanvasRenderingContext2D, src: CanvasImageSource, ch: Ch, R: Raster, strength = 1) {
  const radius = R.surf.glowRadius;
  ctx.save();
  const boost = 1 + .8 * ch.burstGain + .4 * ch.pulse;
  ctx.filter = `blur(${radius * R.dpr}px)`;
  if (R.scheme === 'dark') { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, .55 * boost * strength); }
  else { ctx.globalAlpha = Math.min(1, .35 * boost * strength); }
  ctx.drawImage(src, 0, 0);
  ctx.filter = `blur(${2.6 / 1.1 * radius * R.dpr}px)`; ctx.globalAlpha *= .6; ctx.drawImage(src, 0, 0);
  ctx.restore();
}

export function createSurface(_R: Raster, layer: Layer): LayerInst {
  const a = resolveAttrs<SurfaceAttrs>(layer);
  return {
    post(R) {
      if (!R.fx || R.sticker || (a.scanlines <= 0 && a.foil <= 0)) return;
      const { W, H, size: s, dpr } = R, ch = R.ch, sym = R.sym;
      const activeSweep = ch.sheen > -.9;
      const idleActive = !activeSweep && a.foilIdle > 0 && a.foil > 0;
      const foilOn = a.foil > 0 && (activeSweep || idleActive);
      const sheen = activeSweep
        ? ch.sheen
        : R.reduced
          ? .42
          : .5 + .58 * Math.sin(R.time * Math.PI * 2 + R.look.phase * 6.2831853);
      const foilAmt = activeSweep
        ? a.foil
        : a.foil * a.foilIdle * (R.reduced ? .55 : R.state === 'listening' ? .85 + .3 * ch.pulse : .72);
      const allScope = a.foilScope === 'all';
      const style = a.foilStyle;
      const dark = R.scheme === 'dark';
      const seed = R.look.seed;
      const cellShift = dpr >= 2 ? 1 : 0;

      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x; if (R.A[i] <= 0) continue;
        const [lx, ly, d] = R.local(x, y, ch);
        if (!allScope && d >= 0) continue;
        let r = R.C[i * 3], g = R.C[i * 3 + 1], b = R.C[i * 3 + 2];
        const isSym = !!sym && ((d < 0 && Math.abs(r - sym.colour[0]) < 1 && Math.abs(g - sym.colour[1]) < 1 && Math.abs(b - sym.colour[2]) < 1) || (d < 0 && sym.at(lx, ly)));
        if (foilOn && !isSym) {
          const th = R.thr(x, y);
          const v = (lx + ly) / (2 * s) + .5;
          let crest = 0;

          if (style === 'sheen') {
            const e = Math.abs(v - sheen);
            if (e < a.foilWidth) {
              const w = (1 - e / a.foilWidth) * foilAmt;
              crest = w;
              if (ch.symbolOn && ch.lit > 0 && ch.travel >= 1) {
                const [L, C, Hh] = toOklch([r, g, b]);
                [r, g, b] = fromOklch([Math.min(.95, L + .08 * w), Math.max(C, .14), Hh + w * 2.4]);
              } else {
                [r, g, b] = mix([r, g, b], [255, 255, 255], Math.min(1, .5 * w * w));
              }
            }
          } else if (style === 'holo') {
            const warp = .065 * Math.sin((lx - ly) / (s * .18) + sheen * 5.2);
            const vh = (lx * .78 + ly * .62) / (1.85 * s) + .5 + warp;
            const hw = a.foilWidth * 1.65, e = Math.abs(vh - sheen);
            if (e < hw) {
              const u = 1 - e / hw, w = Math.min(1.4, u * foilAmt);
              crest = w;
              const [L, C, Hh] = toOklch([r, g, b]);
              const hueShift = (vh - sheen) * 11.5 + sheen * 3.4 + (d > 0 ? .55 : 0);
              const targetL = dark ? Math.min(.96, L + .18 * w) : Math.min(.92, L + .14 * w);
              const targetC = Math.min(.26, Math.max(C, .17) + .05 * w);
              const holoRgb = fromOklch([targetL, targetC, Hh + hueShift]);
              const blend = clamp01(u * 1.15 * Math.min(1, foilAmt));
              if (blend > th * .65) [r, g, b] = mix([r, g, b], holoRgb, Math.min(1, .55 + .45 * blend));
              const coreW = a.foilWidth * .3;
              if (e < coreW) {
                const cw = (1 - e / coreW) * Math.min(1, foilAmt);
                if (cw > th * .75) [r, g, b] = mix([r, g, b], [255, 255, 255], Math.min(.92, .45 + .5 * cw));
              }
            }
          } else if (style === 'metallic') {
            const grain = ((x - y) & 3) === 0 ? .08 : 0;
            const e1 = Math.abs(v - sheen), w1 = clamp01(1 - e1 / (a.foilWidth * .46));
            const e2 = Math.abs(v - (sheen - a.foilWidth * .58)), w2 = clamp01(1 - e2 / (a.foilWidth * .28)) * .68;
            const eDark = Math.abs(v - (sheen + a.foilWidth * .4)), wDark = clamp01(1 - eDark / (a.foilWidth * .38));
            const hi = Math.max(w1, w2) * foilAmt;
            crest = hi;
            if (hi > .02) {
              const hot = mix(R.pal.ink2, [255, 255, 255], dark ? .78 : .86);
              const k = clamp01((hi + grain) * (hi > th * .6 ? 1 : .45));
              [r, g, b] = mix([r, g, b], hot, Math.min(.95, k * .88));
            } else if (wDark > .05) {
              const dk = wDark * Math.min(1, foilAmt) * (dark ? .42 : .34);
              if (dk > th * .65) [r, g, b] = mix([r, g, b], R.pal.line, dk);
            }
          } else if (style === 'prism') {
            const curve = clamp01(1 - Math.abs(d) / (s * .42));
            const film = v * 4.5 + sheen * 4.2 + curve * 1.8 + .55 * Math.sin(lx * .22 + sheen * 3.5) * Math.cos(ly * .22 - sheen * 2.8);
            const rimCatch = Math.abs(d) < 2.2 ? 1 - Math.abs(d) / 2.2 : 0;
            const e = Math.abs(v - sheen), band = clamp01(1 - e / (a.foilWidth * 2.1));
            const w = Math.min(1.3, (.32 + .68 * band + .45 * rimCatch) * foilAmt);
            crest = Math.max(band, rimCatch) * foilAmt;
            if (w > .08) {
              const [L, C, Hh] = toOklch([r, g, b]);
              const pearl = fromOklch([
                Math.min(.96, L + (.09 + .1 * rimCatch) * Math.min(1, w)),
                Math.min(.24, Math.max(C, .15) + .04 * band),
                Hh + 1.9 * Math.sin(film),
              ]);
              if (w > th * .55) [r, g, b] = mix([r, g, b], pearl, clamp01(w * .72));
              if (rimCatch > .35 && band > .25 && rimCatch * foilAmt > th * .7) [r, g, b] = mix([r, g, b], [255, 255, 255], .65);
            }
          } else if (style === 'glitter') {
            const hw = a.foilWidth * 1.5, e = Math.abs(v - sheen);
            const band = clamp01(1 - e / hw);
            crest = band * foilAmt;
            if (band > .05) {
              const [L, C, Hh] = toOklch([r, g, b]);
              const wash = fromOklch([Math.min(.95, L + .1 * band * foilAmt), Math.max(C, .14), Hh + (v - sheen) * 5]);
              [r, g, b] = mix([r, g, b], wash, clamp01(band * foilAmt * .45));
            }
            const gx = x >> cellShift, gy = y >> cellShift;
            const h1 = hash(gx, gy, seed ^ 0x51a3);
            const pulse = .5 + .5 * Math.sin(h1 * 53 + sheen * 22 + ch.tick * .35);
            const prob = (.14 + .52 * band) * Math.min(1.2, foilAmt);
            if (h1 > 1 - prob * .38 && pulse > .52) {
              const [L, , Hh] = toOklch([r, g, b]);
              const glint = pulse > .82 ? [255, 255, 255] as [number, number, number] : fromOklch([Math.min(.97, L + .25), .22, Hh + h1 * 6.28]);
              [r, g, b] = mix([r, g, b], glint, Math.min(1, .65 + .35 * pulse));
            }
          }

          if (a.foilSparkle > 0 && style !== 'glitter') {
            const rimBoost = Math.abs(d) < 2 ? .45 : 0;
            const spPow = Math.min(1.3, (crest + rimBoost * foilAmt) * a.foilSparkle);
            if (spPow > .18) {
              const gx = x >> cellShift, gy = y >> cellShift;
              const h1 = hash(gx, gy, seed ^ 0x7f4a);
              const tw = .5 + .5 * Math.sin(h1 * 61 + sheen * 24 + ch.tick * .3);
              if (h1 > 1 - spPow * .22 && tw > .58) {
                [r, g, b] = mix([r, g, b], [255, 255, 255], Math.min(1, .55 + .45 * tw));
              }
            }
          }
        }
        if (a.scanlines > 0 && d < 0 && (y & 1) === 1) [r, g, b] = mix([r, g, b], [0, 0, 0], a.scanlines);
        R.C[i * 3] = r; R.C[i * 3 + 1] = g; R.C[i * 3 + 2] = b;
      }
    },
  };
}
