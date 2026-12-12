// Character trail left along the carried path: newest dense, oldest sparse. Drawn by the host on its own layer (device px).
import type { Raster } from './engine';
import type { Ch } from './motion';
import { glowDraw } from './layers/surface';
import { F35, lerp, ramp } from './util';

export function paintTrail(ctx: CanvasRenderingContext2D, R: Raster, from: [number, number], to: [number, number], ch: Ch) {
  if (ch.trail <= 0) return;
  const k = R.size <= 20 ? 1 : 2, step = 5 * k, len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const n = Math.floor(len / step), tmp = new ImageData(Math.max(1, ctx.canvas.width), Math.max(1, ctx.canvas.height));
  const d = tmp.data, W = tmp.width, H = tmp.height;
  for (let i = 0; i < n; i++) {
    const p = i / Math.max(1, n), age = (1 - p) * 1.6 + (1 - ch.trail) * 1.4;
    if (age > 1.3) continue;
    const lvl = 1 - age / 1.3, chr = ramp[Math.max(1, Math.round(lvl * (ramp.length - 1)))];
    const x = Math.round(lerp(from[0], to[0], p)) - Math.round(1.5 * k), y = Math.round(lerp(from[1], to[1], p)) - Math.round(2.5 * k);
    const g = F35[chr], c = lvl > .6 ? R.pal.ink2 : R.pal.accent;
    for (let jj = 0; jj < 5; jj++) for (let ii = 0; ii < 3; ii++) if (g[jj * 3 + ii] === '1') for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) {
      const X = x + ii * k + u, Y = y + jj * k + v; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const q = (Y * W + X) * 4; d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2]; d[q + 3] = 255 * Math.min(1, .35 + lvl);
    }
  }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.getContext('2d')!.putImageData(tmp, 0, 0);
  if (R.surf.glow > 0) glowDraw(ctx, cv, { ...ch, burstGain: 0, pulse: 0 }, R, R.surf.glow);
  ctx.drawImage(cv, 0, 0);
}
