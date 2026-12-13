// Face layer: silhouette shape, fill tones, bevel, elevation shadow, rim, listening ring, acting stripes, flare and sticker mode.
import { fromOklch, toOklch, type Rgb } from '../base';
import type { FaceAttrs } from '../attrs';
import type { Raster } from '../engine';
import type { LayerInst } from '../layer';
import { resolveAttrs, type Layer } from '../recipe';
import { clamp01, hash, lerp, mix, noisy, ramp } from '../util';

export function facePad(R: { maxFlare: number }, a: FaceAttrs) { return R.maxFlare + (a.style === 'sticker' ? 5 : 3); }

export function createFace(R: Raster, layer: Layer): LayerInst {
  const a = resolveAttrs<FaceAttrs>(layer);
  const swirl = a.fill === 'swirl', type = a.fill === 'ascii', sticker = a.style === 'sticker';
  const P = R.pal;

  /** the face's own transform: uniform pop, squash on the vertical */
  const xform = (ch = R.ch) => { const sc = 1 + ch.pop; return { sc, sx: sc * (1 - ch.squash * .8), sy: sc * (1 + ch.squash) }; };

  function paintFlat() {
    const { W, H, dpr, cx, cy } = R, sym = R.sym;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const lx = (x + .5 - cx) / dpr, ly = (y + .5 - cy) / dpr, d = R.sdf(lx, ly), cov = clamp01(.5 - d * dpr);
      if (cov <= 0) continue; const i = y * W + x;
      R.put(i, P.base, cov);
      if (sym && sym.at(lx, ly)) R.put(i, sym.colour);
    }
  }

  function paintFine() {
    const ch = R.ch, { W, H, dpr, size: s } = R, big = s >= 30, sym = R.sym;
    const { sx, sy } = xform(ch), fcx = R.cx, fcy = R.cy;
    const ga = a.gradAngle ?? R.look.grad, gx = Math.cos(ga), gy = Math.sin(ga);
    const soft = big ? 2 : 1.25;
    const ph1 = R.look.lobePhase[0], ph2 = R.look.lobePhase[1] ?? 1;
    const field = (lx: number, ly: number) => {
      const px = lx / (s / 2), py = ly / (s / 2), r = Math.hypot(px, py), an = Math.atan2(py, px) + ch.spin - (1.4 + ch.twist) * r;
      return .5 + .5 * Math.sin(3 * an + 5.2 * r + ph1 + 1.3 * Math.sin(2 * an - 4 * r + ph2));
    };
    const own = !R.faceTone;
    const clearK = sym ? sym.clearK : 1;
    const shOff = (big ? 2.1 : 1.1) * a.elevation, shBlur = (big ? 2.4 : 1.3) * Math.max(.35, a.elevation);
    const shx = shOff * .52, shy = shOff * .85;
    const bevelW = (big ? 2.3 : 1.3) * (.55 + .45 * a.bevel);
    const hiTone = mix(P.ink2, [255, 255, 255], R.scheme === 'dark' ? .45 : .38);
    const loTone = mix(P.base, P.line, R.scheme === 'dark' ? .62 : .48);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (x + .5 - fcx) / dpr, dy = (y + .5 - fcy) / dpr, lx = dx / sx, ly = dy / sy;
      const d = R.sdf(lx, ly) * Math.min(sx, sy);
      if (d > Math.max(R.maxFlare * 1.8 + 1, shOff + shBlur + 1)) continue;
      const i = y * W + x, th = R.thr(x, y), an = Math.atan2(ly, lx);
      // cast contact shadow from elevated face onto petals/tails behind it
      if (a.elevation > 0 && d > -.25) {
        const dSh = R.sdf(lx - shx, ly - shy) * Math.min(sx, sy);
        if (dSh < shBlur) {
          const under = R.A[i] > .05;
          const fall = clamp01(1 - Math.max(0, dSh) / shBlur);
          const str = fall * a.elevation * (under ? (R.scheme === 'dark' ? .68 : .44) : (R.scheme === 'dark' ? .36 : .18));
          if (str > th * .7) R.put(i, P.line, Math.min(.88, str * 1.15));
        }
      }
      // flare: solid core, dithered outer edge, second hue toward the tip
      if (d > -1 && a.flare > 0) {
        const f = R.flareAt(an, ch, a.flare), reach = f - Math.max(0, d);
        if (reach > 0 && f > .3) {
          const lvl = reach / soft;
          if (lvl >= 1 || lvl > th) {
            let tone = P.ink2;
            if (swirl) { const fv = field(lx, ly) + .25; tone = fv > .78 ? P.accent : fv > .62 ? (fv - .62) / .16 > th ? P.accent : P.ink2 : P.ink2; }
            else if (d > 0 && d / Math.max(f, .01) > .45 + .4 * th) tone = P.accent;
            R.put(i, tone);
          }
        }
      }
      const cov = clamp01(.5 - d * dpr); if (cov <= 0) continue;
      const clear = sym ? sym.clear(lx, ly) : 99, keep = clear > (big ? 1.5 : 1) * clearK;
      let tone: Rgb = P.base;
      if (R.faceTone) tone = R.faceTone(lx, ly, d, th, keep, ch);
      else if (swirl) {
        let fv = field(lx, ly) + .22 * ch.lit + .12 * ch.pulse;
        if (!keep) fv = Math.min(fv, .3);
        tone = fv > .8 ? P.accent : fv > .68 ? ((fv - .68) / .12 > th ? P.accent : P.ink1) : fv > .5 ? P.ink1 : fv > .38 ? ((fv - .38) / .12 > th ? P.ink1 : P.base) : P.base;
      } else if (a.fill === 'gradient') {
        const u = (lx * gx + ly * gy) / s + .5;
        let p1 = clamp01((u - .3) / .45), p2 = clamp01((u - .72) / .35) * .85;
        p1 = lerp(p1, 1, ch.lit); p2 = lerp(p2, .9, ch.lit);
        if (!keep) { p1 = ch.lit; p2 = ch.lit * .9; }
        tone = p2 > th ? P.ink2 : p1 > th ? P.ink1 : P.base;
      } else if (ch.lit > 0) tone = th < ch.lit * .9 ? P.ink1 : P.base;
      // directional bevel along exact SDF normal
      if (a.bevel > 0 && keep && d > -bevelW) {
        const eps = .25, nx = R.sdf(lx + eps, ly) - R.sdf(lx - eps, ly), ny = R.sdf(lx, ly + eps) - R.sdf(lx, ly - eps);
        const nl = Math.hypot(nx, ny);
        if (nl > 1e-4) {
          const ndl = (nx * -.6 + ny * -.8) / nl, ew = 1 - Math.abs(d) / bevelW;
          if (ndl > .15 && ew * ndl * a.bevel > th * .78) tone = hiTone;
          else if (ndl < -.15 && ew * (-ndl) * a.bevel > th * .78) tone = loTone;
        }
      }
      // rim (30/34): dashed pixel ring, 1 css px in from the edge
      if (own && a.rim && big && !swirl && d > -1.6 && d <= -.6) { const dash = Math.floor((an + Math.PI) / (2 * Math.PI) * Math.round(s * 1.7)) % 2 === 0; if (dash && .75 > th) tone = P.ink2; }
      // listening ring: dashed, breathes
      if (own && a.listenRing && ch.ring > 0 && keep && d > (big ? -3.6 : -2.6) && d <= (big ? -2.6 : -1.8)) { const dash = Math.floor((an + Math.PI) / (2 * Math.PI) * Math.round(s * 1.2)) % 2 === 0; if (dash && ch.ring > th * .9) tone = ch.lit > .5 ? P.base : P.ink2; }
      // acting: thin diagonal stripes in a band sweeping up
      if (own && a.stripes && ch.bandGain > 0 && keep && !type) {
        const ud = ((lx + s / 2) + (s / 2 - ly)) / (2 * s), e = (ud - ch.band) / .28, sb = ch.bandGain * Math.exp(-e * e);
        if (((x + y) % (3 * dpr)) < dpr && sb > .15 + .4 * th) tone = P.ink2; else if (sb > .35) tone = ch.lit > .5 ? P.ink1 : P.base;
      }
      R.put(i, tone, cov);
    }
  }

  function paintTypeFace() {
    const ch = R.ch, { dpr, size: s, D } = R, cw = 4, chh = 6, sym = R.sym, clearK = sym ? sym.clearK : 1;
    const fcx = R.cx, fcy = R.cy, ox = fcx - D / 2, oy = fcy - D / 2;
    const ga = a.gradAngle ?? R.look.grad, gx = Math.cos(ga), gy = Math.sin(ga), cols = Math.floor(D / cw), rows = Math.floor(D / chh);
    const mx = (D - cols * cw) / 2, my = (D - rows * chh) / 2, seed = R.look.seed;
    const clearAt = (lx: number, ly: number) => sym ? sym.clear(lx, ly) : 99;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x0 = Math.round(ox + mx + c * cw), y0 = Math.round(oy + my + r * chh);
      const lcx = (x0 + 1.5 - fcx) / dpr, lcy = (y0 + 2.5 - fcy) / dpr;
      if (R.sdf(lcx, lcy) > -1.2) continue;
      let blocked = false; for (const [ex, ey] of [[0, 0], [3, 0], [0, 5], [3, 5], [1.5, 2.5]]) if (clearAt((x0 + ex - fcx) / dpr, (y0 + ey - fcy) / dpr) < 1.5 * clearK) blocked = true;
      if (blocked) continue;
      const u = (lcx * gx + lcy * gy) / s + .5, hz = hash(c, r, seed);
      const lvl = clamp01(u * 1.15 + (hz - .5) * .4);
      let tone = P.ink1, glyph: string;
      const shimmer = hash(c, r, ch.tick + seed) < .12 ? (hash(r, c, ch.tick) < .5 ? -1 : 1) : 0;
      let idx = Math.round(lvl * (ramp.length - 1)) + shimmer; idx = Math.max(0, Math.min(ramp.length - 1, idx));
      glyph = ramp[idx];
      if (ch.lit > 0) { glyph = ch.pulse > .45 ? '+' : ':'; tone = P.ink2; if (lvl < .15) glyph = '.'; }
      if (ch.bandGain > 0) { const ud = ((lcx + s / 2) + (s / 2 - lcy)) / (2 * s), e = (ud - ch.band) / .3, sb = ch.bandGain * Math.exp(-e * e); if (sb > .25 + .3 * hz) { glyph = noisy[Math.floor(hash(c, r, ch.tick) * noisy.length)]; tone = P.ink2; } }
      if (ch.scramble > 0) {
        const rad = Math.hypot(lcx, lcy) / (s / 2);
        if (rad > (1 - ch.scramble) * 1.5 - .1) { glyph = noisy[Math.floor(hash(c, r, ch.tick) * noisy.length)]; tone = P.ink2; }
      }
      if (glyph === ' ') continue;
      R.glyph(glyph, x0, y0, 1, glyph === '@' || glyph === '#' ? P.ink2 : tone);
    }
  }

  function paintCard() {
    const ch = R.ch, { W, H, dpr, size: s } = R, big = s >= 30, sym = R.sym, surf = R.surf;
    const q = Math.max(1, Math.round(dpr));
    const fcx = R.cx + ch.shake[0] * dpr, fcy = R.cy - Math.round(ch.bob) * dpr - ch.lift * dpr + ch.shake[1] * dpr;
    const { sx, sy } = xform(ch), ct = Math.cos(-ch.tilt), st = Math.sin(-ch.tilt);
    const shOff = (big ? 2 : 1) + ch.lift * .75 + Math.max(0, ch.bob) * .5;
    const local = (X: number, Y: number): [number, number] => { const dx = (X - fcx) / dpr, dy = (Y - fcy) / dpr; return [(dx * ct - dy * st) / sx, (dx * st + dy * ct) / sy]; };
    const unionD = (lx: number, ly: number) => { const d = R.sdf(lx, ly) * Math.min(sx, sy); const f = R.flareAt(Math.atan2(ly, lx), ch, a.flare); return { d, u: d - (f > .4 ? Math.round(f) : 0) }; };
    const selected = ch.lit > .5 && ch.ring > 0, fw = surf.foilWidth;
    for (let Y = 0; Y < H; Y += q) for (let X = 0; X < W; X += q) {
      const [lx, ly] = local(X + q / 2, Y + q / 2), { d, u } = unionD(lx, ly);
      let tone: Rgb | null = null, alpha = 1;
      if (u < 0) {
        if (d < 0) {
          tone = P.base;
          if (d > -1.2 && lx + ly < -s * .15) tone = P.ink1;
          else if (d > -1.2 && lx + ly > s * .2) tone = mix(P.base, P.line, .35);
          if (ch.lit > 0 && d < -1.2 && hash(X / q | 0, Y / q | 0) < ch.lit * .5) tone = P.ink1;
          if (sym && ch.symbolOn) {
            if (sym.at(lx, ly, true)) tone = sym.colour;
            else if (sym.at(lx - 1, ly - 1, true)) tone = P.line;
          }
        } else tone = P.ink2;
        if (ch.sheen > -.9) {
          const v = (lx + ly) / (2 * s) + .5, e = Math.abs(v - ch.sheen);
          if (e < fw && tone !== sym?.colour) {
            const w = 1 - e / fw;
            if (ch.symbolOn && ch.lit > 0 && ch.travel >= 1) { const [L, C, Hh] = toOklch(tone); tone = fromOklch([Math.min(.95, L + .08 * w), Math.max(C, .14), Hh + w * 2.4]); }
            else tone = mix(tone, [255, 255, 255], .5 * w * w);
          }
        }
      } else if (u < 1) tone = selected ? mix(P.ink2, [255, 255, 255], .15 * ch.pulse) : P.line;
      else if (a.shadow) {
        const [sx2, sy2] = local(X + q / 2 - shOff * dpr, Y + q / 2 - shOff * dpr);
        if (unionD(sx2, sy2).u < 1) { tone = P.shadow; alpha = R.scheme === 'dark' ? .5 : .22; }
      }
      if (!tone) continue;
      for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) {
        const XX = X + i, YY = Y + j; if (XX >= W || YY >= H) continue;
        let c = tone;
        if (u < 0 && (YY & 1) === 1 && surf.scanlines > 0) c = mix(c, [0, 0, 0], surf.scanlines);
        R.put(YY * W + XX, c, alpha);
      }
    }
  }

  return {
    prepare(r) { r.stickerSymbol = sticker; r.sticker = sticker; },
    paint(r) {
      if (!r.fx) paintFlat(); else if (sticker) paintCard(); else paintFine();
      if (r.fx && type && !sticker) paintTypeFace();
    },
  };
}
