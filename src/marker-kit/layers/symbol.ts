// Symbol layer: 1-2 graphemes fitted into the face, as whole cells (default), vector text, or ASCII characters,
// with the colour rule (white or #14120f by minimum contrast over the tones it sits on) and the 1-cell clear zone.
import { contrast, glyphColour, symbolFont, type Rgb } from '../base';
import type { SymbolAttrs } from '../attrs';
import type { Raster, SymbolData } from '../engine';
import type { LayerInst } from '../layer';
import { resolveAttrs, type Layer } from '../recipe';
import { clamp01, graphemes } from '../util';

export interface SymbolRaster { mask: Uint8Array; height: number; width: number; shown: string }

export function rasterSymbolFit(sym: string, n: number, fit = 1): SymbolRaster & { k: number } {
  const S = 8, box = n * S, cv = document.createElement('canvas'); cv.width = box; cv.height = box;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const measure = (s: string) => {
    cx.font = symbolFont(100); const m = cx.measureText(s);
    const w = Math.max(1, (m.actualBoundingBoxLeft ?? 0) + (m.actualBoundingBoxRight ?? m.width ?? 60));
    const h = Math.max(1, (m.actualBoundingBoxAscent ?? 72) + (m.actualBoundingBoxDescent ?? 12));
    const bw = (graphemes(s).length > 1 ? .8 : .58) * box * fit, bh = .6 * box * fit, k = Math.min(bw / w, bh / h);
    return { k, w: w * k / S, h: h * k / S };
  };
  let shown = sym, f = measure(sym);
  if (graphemes(sym).length > 1 && f.h < 6) { shown = graphemes(sym)[0]; f = measure(shown); }
  cx.clearRect(0, 0, box, box); cx.fillStyle = '#fff'; cx.font = symbolFont(100 * f.k);
  const m = cx.measureText(shown);
  const left = m.actualBoundingBoxLeft ?? 0, right = m.actualBoundingBoxRight ?? m.width ?? 0;
  const asc = m.actualBoundingBoxAscent ?? 0, desc = m.actualBoundingBoxDescent ?? 0;
  cx.fillText(shown, box / 2 - (right - left) / 2, box / 2 + (asc - desc) / 2);
  const px = cx.getImageData(0, 0, box, box).data, mask = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let a = 0; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) a += px[((y * S + j) * box + x * S + i) * 4 + 3];
    mask[y * n + x] = a / (S * S * 255) >= .42 ? 1 : 0;
  }
  return { mask, height: Math.round(f.h), width: Math.round(f.w), shown, k: f.k };
}

const LIGHT: Rgb = [255, 255, 255], DARK: Rgb = [0x14, 0x12, 0x0f];

export function createSymbol(R: Raster, layer: Layer, symbol: string): LayerInst {
  const a = resolveAttrs<SymbolAttrs>(layer), s = R.size, D = R.D, dpr = R.dpr, P = R.pal;
  const text = a.text ?? symbol;
  const tones = a.tones === '4' ? [P.base, P.ink1, P.ink2, P.accent] : [P.base, P.ink1, P.ink2];
  let colour: Rgb, ratio: number;
  if (a.colour === 'auto') { const gc = glyphColour(tones, a.minContrast); colour = gc.colour; ratio = gc.ratio; }
  else { colour = a.colour === 'light' ? LIGHT : DARK; ratio = Math.min(...tones.map(p => contrast(colour, p))); }
  const fr = rasterSymbolFit(text, D, a.fit), fine = fr.mask;
  const pix = rasterSymbolFit(text, s, a.fit).mask;
  const pts: number[] = []; for (let i = 0; i < D * D; i++) if (fine[i]) pts.push(i);
  const fineClear = new Float32Array(D * D).fill(99);
  for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) { let d = 99; for (const p of pts) { const e = Math.max(Math.abs(p % D - x), Math.abs(((p / D) | 0) - y)); if (e < d) d = e; } fineClear[y * D + x] = d; }
  const data: SymbolData = {
    at(lx, ly, pixel = false) {
      if (pixel) { const x = Math.floor(lx + s / 2), y = Math.floor(ly + s / 2); return x >= 0 && y >= 0 && x < s && y < s && !!pix[y * s + x]; }
      const x = Math.floor((lx + s / 2) * dpr), y = Math.floor((ly + s / 2) * dpr);
      return x >= 0 && y >= 0 && x < D && y < D && !!fine[y * D + x];
    },
    clear(lx, ly) {
      const x = Math.floor((lx + s / 2) * dpr), y = Math.floor((ly + s / 2) * dpr);
      return x >= 0 && y >= 0 && x < D && y < D ? fineClear[y * D + x] / dpr : 99;
    },
    colour, ratio, shadow: a.shadow === 'registration', blink: a.blink, clearK: a.clear, shown: fr.shown,
  };
  R.sym = data;
  const vector = a.render === 'vector', ascii = a.render === 'ascii';

  function paintAscii() {
    const ch = R.ch, cw = 4, chh = 6, cols = Math.floor(D / cw), rows = Math.floor(D / chh), ox = R.cx - D / 2, oy = R.cy - D / 2;
    const mx = (D - cols * cw) / 2, my = (D - rows * chh) / 2;
    const cell = (c: number, r: number) => { let n = 0; for (let j = 0; j < chh; j++) for (let i = 0; i < cw; i++) { const x = c * cw + i + Math.round(mx), y = r * chh + j + Math.round(my); if (x >= 0 && y >= 0 && x < D && y < D && fine[y * D + x]) n++; } return n / (cw * chh); };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const v = cell(c, r); if (v < .3) continue;
      const edge = cell(c - 1, r) < .3 || cell(c + 1, r) < .3 || cell(c, r - 1) < .3 || cell(c, r + 1) < .3;
      const x0 = Math.round(ox + mx + c * cw), y0 = Math.round(oy + my + r * chh);
      if (a.blink && !ch.symbolOn) continue;
      R.glyph(edge ? '#' : '@', x0, y0, 1, colour);
    }
  }

  return {
    paint(r) {
      if (r.stickerSymbol && r.fx) return;
      const ch = r.ch, { W, H, big } = r;
      if (ascii && r.fx) { paintAscii(); return; }
      if (vector && r.fx) return;
      const sc = 1 + ch.pop, sx = sc * (1 - ch.squash * .8), sy = sc * (1 + ch.squash);
      const slip = a.shadowSlip > 0 && big && r.fx && !r.reduced && ch.bandGain > 0 && ch.band >= .25 && ch.band <= .75 ? a.shadowSlip : 0;
      const off = (big ? 1 : 1 / dpr) + slip;
      const x0 = Math.max(0, Math.floor(r.cx - r.D * .6 * sc - 2)), x1 = Math.min(W, Math.ceil(r.cx + r.D * .6 * sc + 2));
      const y0 = Math.max(0, Math.floor(r.cy - r.D * .6 * sc - 2)), y1 = Math.min(H, Math.ceil(r.cy + r.D * .6 * sc + 2));
      const symbolOn = r.fx ? (a.blink ? ch.symbolOn : true) : true;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * W + x;
        if (!r.fx) { const lx = (x + .5 - r.cx) / dpr, ly = (y + .5 - r.cy) / dpr; if (clamp01(.5 - r.sdf(lx, ly) * dpr) > 0 && data.at(lx, ly)) r.put(i, colour); continue; }
        const lx = (x + .5 - r.cx) / dpr / sx, ly = (y + .5 - r.cy) / dpr / sy, cov = clamp01(.5 - r.sdf(lx, ly) * Math.min(sx, sy) * dpr);
        if (cov <= 0 || !symbolOn) continue;
        const on = data.at(lx, ly);
        if (data.shadow && !on && data.at(lx - off, ly - off)) r.put(i, P.accent, cov);
        if (on) r.put(i, colour, cov);
      }
    },
    overlay(r, ctx) {
      if (!vector || !r.fx || r.stickerSymbol) return;
      const ch = r.ch; if (!(a.blink ? ch.symbolOn : true)) return;
      const sc = 1 + ch.pop, sx = sc * (1 - ch.squash * .8), sy = sc * (1 + ch.squash);
      ctx.save(); ctx.translate(r.cx, r.cy); ctx.scale(sx, sy); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.font = symbolFont(100 * fr.k / 8);
      const m = ctx.measureText(fr.shown);
      const px = -((m.actualBoundingBoxRight ?? m.width ?? 0) - (m.actualBoundingBoxLeft ?? 0)) / 2;
      const py = ((m.actualBoundingBoxAscent ?? 0) - (m.actualBoundingBoxDescent ?? 0)) / 2;
      const off = r.big ? dpr : 1;
      if (data.shadow) { ctx.fillStyle = `rgb(${P.accent.join(' ')})`; ctx.fillText(fr.shown, px + off, py + off); }
      ctx.fillStyle = `rgb(${colour.join(' ')})`; ctx.fillText(fr.shown, px, py);
      ctx.restore();
    },
  };
}
