// Tails layer: V / bookmark / bow tails, cloth ribbon, character ribbon, and flat/wave/typed ribbons.
import { bayer4 } from '../../procedural-cover';
import type { Rgb } from '../base';
import type { TailAttrs } from '../attrs';
import type { Raster } from '../engine';
import { glyphScaleFor } from '../engine';
import type { LayerInst } from '../layer';
import { resolveAttrs, type Layer } from '../recipe';
import type { TailLayout } from '../schema';
import { easeOut3, expoOut, graphemes, hash, mix, noisy, rgbCss, seg, spring } from '../util';
import { glowDraw } from './surface';

interface LayoutRow { count: number; angle: number; spread: number; width: number; ampK: number; twistK: number; waveFrom: number; sway: number; lenK: number; cloth: boolean }

export const layoutTable: Partial<Record<TailLayout, LayoutRow>> = {
  v: { count: 2, angle: .55, spread: .14, width: .24, ampK: .15, twistK: .5, waveFrom: .55, sway: 0, lenK: 1, cloth: false },
  bookmark: { count: 1, angle: .12, spread: .32, width: .42, ampK: .2, twistK: .3, waveFrom: .4, sway: .06, lenK: 1, cloth: false },
  bow: { count: 2, angle: 1, spread: .1, width: .3, ampK: 0, twistK: .6, waveFrom: .3, sway: 0, lenK: .85, cloth: false },
  cloth: { count: 1, angle: 0, spread: 0, width: .44, ampK: 1, twistK: 1, waveFrom: 0, sway: 0, lenK: 1, cloth: true },
  chars: { count: 1, angle: 0, spread: 0, width: .44, ampK: 1, twistK: 1, waveFrom: 0, sway: 0, lenK: 1, cloth: true },
};
export const isCloth = (l: TailLayout) => !!layoutTable[l];

interface Frame { big: boolean; cp: number; sp: number; ax: number; rw: number; len: number; ph: number; lam: number; flap: number; ampK: number; twistK: number; waveFrom: number; hide: number }

export const tailPx = (size: number, hostPx: number, a: TailAttrs) => Math.min(hostPx, a.length * size, size * .8);

export function createTails(R: Raster, layer: Layer): LayerInst {
  const a = resolveAttrs<TailAttrs>(layer), s = R.size, L = layoutTable[a.layout], P = R.pal;
  const tail = tailPx(s, R.ribbonPx, a) * (L?.lenK ?? 1), len = s / 2 + tail;
  const glyphs = a.layout === 'chars', k = glyphScaleFor(s, glyphs);

  function frames(R: Raster): Frame[] {
    const big = s >= 30, ch = R.ch, arriving = R.state === 'arriving' && !R.reduced, t = R.time, r4 = R.r4;
    const behind = R.carryDir + Math.PI, down = Math.PI / 2;
    const diff = ((behind - down) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    const T = R.timings.travel;
    const sw = !arriving ? 0 : r4 ? (t < T ? easeOut3(seg(t, 0, T * .28)) : 1 - easeOut3(seg(t, T, T + .35))) : t < .26 ? expoOut(seg(t, 0, .08)) : spring(t - .26, 1.6, 5.5);
    const cycles = R.state === 'idle' ? 5 : R.state === 'listening' ? 2 : 1.6, ph = 2 * Math.PI * t * cycles;
    const flap = r4 ? 1 + (arriving && t < T ? .6 : 0) : 1 + (arriving && t < .3 ? 1.3 : 0) + .4 * Math.abs(ch.twist) / 3;
    const base = { big, ph, lam: big ? 16 : 11, flap, hide: 0 };
    const row = L!, count = a.count ?? row.count, angle = a.angle ?? row.angle, spread = a.spread ?? row.spread;
    const rw = a.width !== null ? s * a.width : row.cloth ? Math.max(5, Math.round(s * row.width)) : s * row.width;
    const shape = { rw, ampK: a.flutter ?? row.ampK, twistK: a.twist ?? row.twistK, waveFrom: a.waveFrom ?? row.waveFrom };
    const sway = (a.sway ?? row.sway) * Math.sin(ph * .5);
    const hide = R.tails.moving && R.tails.tuck > 0 ? s * .4 : 0;
    const out: Frame[] = [];
    for (let i = 0; i < count; i++) {
      const f = count === 1 ? 1 : 2 * i / (count - 1) - 1, dpsi = angle * f, offX = spread * f;
      const psi = down + dpsi * (1 - .6 * sw) + diff * .85 * sw + sway;
      out.push({ ...base, ...shape, cp: Math.cos(psi), sp: Math.sin(psi), ax: offX * s, len, hide });
    }
    return out;
  }

  function ribbonAt(R: Raster, px: number, py: number, f: Frame) {
    const ch = R.ch;
    px -= f.ax;
    const reach = f.hide ? f.hide + (f.len - f.hide) * ch.ribbon : ch.ribbon * f.len;
    const along = px * f.cp + py * f.sp; if (along < 0 || along > reach || (f.hide && ch.ribbon <= 0)) return null;
    const across = -px * f.sp + py * f.cp, u = along / f.len, env = u ** 1.2, moving = seg(u, f.waveFrom, 1) ** 1.2;
    const wave = 2 * Math.PI * along / f.lam - f.ph + R.phase;
    const whip = ch.bandGain * Math.exp(-(((u - ch.band) / .16) ** 2));
    const c = (((f.big ? 1.9 : 1) * f.flap + 2.2 * whip) * f.ampK) * moving * Math.sin(wave);
    const tw = (.25 + .95 * moving) * f.twistK * Math.sin(2 * Math.PI * along / (f.lam * 2.4) - f.ph * .6 + 2 * R.phase);
    const half = f.rw / 2 * Math.max(.38, Math.abs(Math.cos(tw)));
    let off = across - c;
    const fromEnd = (f.hide ? reach : f.len) - along, split = f.rw * 1.1;
    if (fromEnd < split) { const side = off < 0 ? -1 : 1, kk = 1 - fromEnd / split; off -= side * .45 * kk * kk * Math.sin(f.ph * 1.3 + side * 1.7 + along * .4) * (f.big ? 1.2 : .7) * Math.max(f.ampK, .4); }
    if (Math.abs(off) > half) return null;
    const nd = f.rw * .55; if (fromEnd < nd && Math.abs(off) / half < 1 - fromEnd / nd) return null;
    const back = Math.cos(tw) < 0, light = Math.sin(tw) * .7 + Math.cos(wave) * .5 * Math.min(1, env * 1.6);
    return { along, off, half, back, light };
  }

  function paintCloth(R: Raster) {
    const ch = R.ch; if (ch.ribbon <= 0) return;
    const { W, H, dpr } = R, fr = frames(R), big = s >= 30;
    const hit = (px: number, py: number) => { for (const f of fr) { const r = ribbonAt(R, px, py, f); if (r) return r; } return null; };
    if (!glyphs) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const px = (x + .5 - R.cx) / dpr, py = (y + .5 - R.cy) / dpr, r = hit(px, py); if (!r) continue;
        const th = R.thr(x, y), ao = Math.abs(r.off);
        let tone: Rgb = r.back ? P.accent : P.base;
        if ((r.light - .2) * 2 > th) tone = r.back ? mix(P.accent, P.ink2, .5) : P.ink2;
        else if ((-r.light - .25) * 2 > th) tone = mix(r.back ? P.accent : P.base, P.line, .4);
        if (big && ao > r.half - 1.5 && ao < r.half - .8) tone = r.back ? P.base : P.accent;
        if (big && !r.back && ao > r.half - 2.4 && ao < r.half - 1.9 && Math.floor(r.along * dpr / 2) % 2 === 0) tone = P.ink2;
        if ((Math.floor(r.along * dpr) & 1) === 1) tone = mix(tone, P.line, .1);
        const under = R.sdf(px, py); if (under > 0 && under < 1.6 && under / 1.6 < th) tone = mix(tone, P.line, .5);
        if (ao > r.half - .5 / dpr) tone = mix(tone, P.line, .45);
        R.put(y * W + x, tone);
      }
      return;
    }
    const cw = 4 * k, chh = 6 * k;
    for (let Y = 0; Y < H; Y += chh) for (let X = 0; X < W; X += cw) {
      const px = (X + cw / 2 - R.cx) / dpr, py = (Y + chh / 2 - R.cy) / dpr; if (R.sdf(px, py) < .5) continue;
      const r = hit(px, py); if (!r) continue;
      const edge = Math.abs(r.off) > r.half - 1.2 * k / dpr * 2;
      const chr = edge ? (r.back ? ':' : '|') : r.back ? '%' : r.light > .45 ? '#' : r.light > .1 ? '+' : r.light > -.3 ? '=' : '-';
      R.glyph(chr, X, Y, k, r.back ? P.accent : r.light > .1 ? P.ink2 : mix(P.ink2, P.accent, .35));
    }
  }

  function paintFlat(R: Raster, pixel: boolean) {
    const ch = R.ch, { W, dpr } = R, rw = Math.max(5, Math.round(s * .46) | 1), shown = ch.ribbon * len, notch = pixel ? rw / 3 : rw / 2;
    const q = pixel ? Math.max(1, Math.round(dpr)) : 1, fcx = pixel ? Math.round(R.cx / q) * q : R.cx, fcy = pixel ? Math.round(R.cy / q) * q : R.cy;
    for (let yy = 0; yy < Math.ceil(len * dpr); yy += q) {
      const ycss = yy / dpr; if (ycss > shown) break;
      for (let xx = -Math.ceil(rw * dpr / 2); xx < Math.ceil(rw * dpr / 2); xx += q) {
        const xcss = (xx + q / 2) / dpr, fromEnd = len - ycss; if (Math.abs(xcss) > rw / 2) continue;
        if (fromEnd < notch && Math.abs(xcss) < notch - fromEnd) continue;
        const X = Math.round(fcx + xx), Y = Math.round(fcy + yy); if (X < 0 || X >= W || Y >= R.H) continue;
        const th = pixel ? (bayer4[((Y / q | 0) & 3) * 4 + ((X / q | 0) & 3)] + .5) / 16 : R.thr(X, Y), g = 1 - ycss / len;
        const edge = pixel && (Math.abs(xcss) > rw / 2 - 1 || fromEnd < 1 || (fromEnd < notch + 1 && Math.abs(Math.abs(xcss) - (notch - fromEnd)) < 1));
        const tone = edge ? P.line : g * 1.15 > th ? P.ink2 : g + .55 > th ? P.accent : P.base;
        for (let j = 0; j < q; j++) for (let kk = 0; kk < q; kk++) R.put((Y + j) * W + X + kk, tone);
      }
    }
  }

  function paintWave(R: Raster) {
    const ch = R.ch, { W, H, dpr } = R, big = s >= 30, rw = Math.max(5, Math.round(s * .46) | 1), shown = ch.ribbon * len;
    const cycles = R.state === 'idle' ? 5 : R.state === 'listening' ? 2 : 1.6;
    const ph = 2 * Math.PI * R.time * cycles, lam = big ? 22 : 14, flap = 1 + .4 * Math.abs(ch.twist);
    for (let yy = 0; yy < Math.ceil(len * dpr); yy++) {
      const ycss = yy / dpr; if (ycss > shown) break;
      const u = ycss / len, env = u ** 1.3, wave = 2 * Math.PI * ycss / lam - ph + R.phase;
      const whip = ch.bandGain * Math.exp(-(((u - ch.band) / .16) ** 2));
      const dx = ((big ? 1.1 : .7) * flap + 1.8 * whip) * env * Math.sin(wave), slope = Math.cos(wave) * Math.min(1, env * 1.6);
      const width = rw * (1 - .16 * Math.abs(Math.cos(wave)) * env), notch = width / 2, fromEnd = len - ycss;
      for (let xx = -Math.floor(width * dpr / 2); xx < Math.ceil(width * dpr / 2); xx++) {
        const xcss = (xx + .5) / dpr; if (fromEnd < notch && Math.abs(xcss) < notch - fromEnd) continue;
        const X = Math.round(R.cx + dx * dpr + xx), Y = Math.round(R.cy + yy); if (X < 0 || X >= W || Y >= H) continue;
        const th = R.thr(X, Y), g = 1 - u;
        let tone = g * 1.15 > th ? P.ink2 : g + .55 > th ? P.accent : P.base;
        if ((slope - .4) * 2.5 > th) tone = P.ink2;
        else if ((-slope - .4) * 2.5 > th) tone = P.ink1;
        R.put(Y * W + X, tone);
      }
    }
  }

  function paintTyped(R: Raster, ctx: CanvasRenderingContext2D) {
    const ch = R.ch, dpr = R.dpr, fs = 7, lh = 7.5, cols = 3, adv = 4.3;
    const x0 = R.cx / dpr - cols * adv / 2, y0 = R.cy / dpr + s / 2 + 1.5, rows = Math.max(1, Math.floor((len - s / 2 - 1) / lh));
    const typed = Math.min(rows * cols, Math.floor(ch.ribbon * rows * cols + (ch.ribbon > 0 ? 1 : 0)));
    const layerCv = document.createElement('canvas'); layerCv.width = R.W; layerCv.height = R.H;
    const lc = layerCv.getContext('2d')!; lc.scale(dpr, dpr); lc.font = `600 ${fs}px "JetBrains Mono", ui-monospace, Menlo, monospace`; lc.textBaseline = 'top';
    const dens = ['#', '%', '*', '+', '=', ':', '.'], seed = R.look.seed;
    const first = R.sym?.shown ? (graphemes(R.sym.shown)[0] ?? '') : '';
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c; if (i >= typed) break;
      const last = r === rows - 1, g = r / Math.max(1, rows - 1);
      let chr = last ? (c === 0 ? '\\' : c === cols - 1 ? '/' : ' ') : dens[Math.min(dens.length - 1, Math.floor(g * dens.length + hash(r, c, seed) * 1.2))];
      if (i >= typed - 2 && ch.ribbon < 1) chr = noisy[Math.floor(hash(r, c, ch.tick) * noisy.length)];
      if (r === 0 && c === 1 && first) chr = first;
      lc.fillStyle = rgbCss(g < .5 ? P.ink2 : P.accent);
      lc.fillText(chr, x0 + c * adv, y0 + r * lh);
    }
    const strength = R.surf.glow;
    if (strength > 0) glowDraw(ctx, layerCv, { ...ch, burstGain: ch.ribbon < 1 ? .6 : 0 }, R, .8 * strength);
    ctx.drawImage(layerCv, 0, 0);
  }

  return {
    prepare(R) {
      R.tails = { active: true, ribbon: tail, moving: a.show === 'moving', tuck: R.tails.tuck, hold: a.hold };
    },
    paint(R) {
      if (a.layout === 'none' || a.layout === 'typed') return;
      if (L) paintCloth(R); else if (a.layout === 'flat') { if (R.ch.ribbon > 0) paintFlat(R, R.sticker); } else if (a.layout === 'wave') paintWave(R);
    },
    overlay(R, ctx) { if (a.layout === 'typed') paintTyped(R, ctx); },
  };
}
