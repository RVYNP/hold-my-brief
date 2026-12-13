// The raster every layer paints into: two RGBA float planes (main and glyph/glow), threshold maps, face SDFs and the 3x5 glyph blitter.
import { bayer4, bayer8, blue } from '../procedural-cover';
import type { Rgb, Scheme, SealLook, State } from './base';
import type { Palette } from './palette';
import type { Timings, Ch } from './motion';
import { rest } from './motion';
import type { FaceShape, SurfaceAttrs } from './attrs';
import { F35 } from './util';

export type FaceTone = (lx: number, ly: number, d: number, th: number, keep: boolean, ch: Ch) => Rgb;
/** What the symbol layer publishes for the face (and anything else that needs the mask). */
export interface SymbolData {
  /** is the symbol in local face css px (fine = device cells, pixel = css-px sprite) */
  at(lx: number, ly: number, pixel?: boolean): boolean;
  /** Chebyshev distance in css px to the nearest symbol cell */
  clear(lx: number, ly: number): number;
  colour: Rgb; ratio: number; shadow: boolean; blink: boolean; clearK: number; shown: string;
}
export interface TailInfo { active: boolean; ribbon: number; moving: boolean; tuck: number; hold: number }

let blueTable: Float32Array | undefined;
export const blueNoise = () => blueTable ??= blue();

export interface RasterInit {
  size: number; dpr: number; pad: number; ribbonPx: number; scheme: Scheme; kind: string; look: SealLook; pal: Palette;
  fold: number; fold2: number; phase: number; timings: Timings; method: 'blue' | 'bayer4' | 'bayer8'; cell: number; radius: number; faceShape?: FaceShape; symbol: string; surf: SurfaceAttrs;
}

export class Raster {
  readonly size: number; readonly dpr: number; readonly D: number; readonly W: number; readonly H: number; readonly pad: number; readonly ribbonPx: number;
  readonly scheme: Scheme; readonly kind: string; readonly look: SealLook; readonly pal: Palette; readonly timings: Timings; readonly r4: boolean;
  readonly fold: number; readonly fold2: number; readonly phase: number; readonly symbol: string; readonly surf: SurfaceAttrs;
  readonly maxFlare: number; readonly radius: number; readonly faceShape: FaceShape; readonly cell: number; method: 'blue' | 'bayer4' | 'bayer8';
  readonly C: Float32Array; readonly A: Float32Array; readonly GC: Float32Array; readonly GA: Float32Array; readonly bt = blueNoise();
  // per frame
  ch: Ch = rest(); state: State = 'idle'; time = 0; reduced = false; fx = true; glyphUsed = false; faceTone?: FaceTone; sym?: SymbolData; tails: TailInfo = { active: false, ribbon: 0, moving: false, tuck: 0, hold: .2 };
  /** the sticker face draws the symbol itself (css-pixel sprite with its own shadow) */
  stickerSymbol = false; sticker = false;
  /** carry direction for streaming tails (radians, screen y down) */
  carryDir = -Math.PI / 4;
  constructor(i: RasterInit) {
    this.size = i.size; this.dpr = i.dpr; this.D = Math.round(i.size * i.dpr); this.pad = i.pad; this.ribbonPx = i.ribbonPx;
    this.scheme = i.scheme; this.kind = i.kind; this.look = i.look; this.pal = i.pal; this.timings = i.timings; this.r4 = i.timings.r4;
    this.fold = i.fold; this.fold2 = i.fold2; this.phase = i.phase; this.symbol = i.symbol; this.radius = i.radius; this.faceShape = i.faceShape ?? 'squircle'; this.cell = i.cell; this.method = i.method; this.surf = i.surf;
    this.maxFlare = i.size <= 20 ? 3 : 5.5;
    this.W = Math.round((i.size + 2 * i.pad) * i.dpr); this.H = Math.round((i.size + 2 * i.pad + (i.ribbonPx ? Math.ceil(i.ribbonPx) : 0)) * i.dpr);
    const n = this.W * this.H;
    this.C = new Float32Array(n * 3); this.A = new Float32Array(n); this.GC = new Float32Array(n * 3); this.GA = new Float32Array(n);
  }
  get big() { return this.size >= 30; }
  /** rest centre of the face, device px */
  get cx() { return this.W / 2; }
  get cy() { return (this.pad + this.size / 2) * this.dpr; }
  clear() { this.C.fill(0); this.A.fill(0); this.GC.fill(0); this.GA.fill(0); this.glyphUsed = false; }

  /** dither threshold at a device pixel; `cell` > 1 holds it over cell × cell pixels */
  thr(x: number, y: number) {
    if (this.cell > 1) { x = Math.floor(x / this.cell); y = Math.floor(y / this.cell); }
    const m = this.method;
    return m === 'blue' ? this.bt[(y & 31) * 32 + (x & 31)] : m === 'bayer4' ? (bayer4[(y & 3) * 4 + (x & 3)] + .5) / 16 : bayer8(x, y);
  }
  put(i: number, c: Rgb, a = 1, glyph = false) {
    if (a <= 0 || i < 0 || i >= this.A.length) return;
    const C = glyph ? this.GC : this.C, A = glyph ? this.GA : this.A, da = A[i], oa = a + da * (1 - a);
    for (let k = 0; k < 3; k++) C[i * 3 + k] = (c[k] * a + C[i * 3 + k] * da * (1 - a)) / oa;
    A[i] = oa;
    if (glyph) this.glyphUsed = true;
  }
  /** signed distance in css px to the face silhouette */
  sdf(lx: number, ly: number) {
    const s = this.size, half = s / 2;
    if (this.faceShape === 'squircle') {
      const r = this.radius * s, qx = Math.abs(lx) - (half - r), qy = Math.abs(ly) - (half - r);
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    }
    if (this.faceShape === 'diamond') {
      const u = (lx + ly) * Math.SQRT1_2, v = (lx - ly) * Math.SQRT1_2;
      const b = half * .78, r = half * .22, qx = Math.abs(u) - (b - r), qy = Math.abs(v) - (b - r);
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    }
    if (this.faceShape === 'hex') {
      const kx = -.866025404, ky = .5, kz = .577350269, cr = s * .08, hr = half * .92 - cr;
      let px = Math.abs(lx), py = Math.abs(ly);
      const dot = 2 * Math.min(kx * px + ky * py, 0);
      px -= dot * kx; py -= dot * ky;
      px -= Math.max(-kz * hr, Math.min(kz * hr, px)); py -= hr;
      return Math.hypot(px, py) * Math.sign(py) - cr;
    }
    if (this.faceShape === 'oct') {
      const kx = -.9238795325, ky = .3826834323, kz = .4142135623, cr = s * .06, or = half * .96 - cr;
      let px = Math.abs(lx), py = Math.abs(ly);
      let dot = 2 * Math.min(kx * px + ky * py, 0); px -= dot * kx; py -= dot * ky;
      dot = 2 * Math.min(-kx * px + ky * py, 0); px -= dot * (-kx); py -= dot * ky;
      px -= Math.max(-kz * or, Math.min(kz * or, px)); py -= or;
      return Math.hypot(px, py) * Math.sign(py) - cr;
    }
    if (this.faceShape === 'pill') {
      const bx = half * .84, by = half * 1.06, r = half * .72, qx = Math.abs(lx) - (bx - r), qy = Math.abs(ly) - (by - r);
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    }
    // shield: heraldic bookmark crest
    const cx = half * .45, cy = -half * .28, rad = half * 1.37;
    const dSide = Math.hypot(Math.abs(lx) + cx, ly - cy) - rad;
    const dTop = -ly - half * .88, k = half * .22;
    const h = Math.max(k - Math.abs(dSide - dTop), 0);
    return Math.max(dSide, dTop) + h * h / (4 * k);
  }
  /** local coords of a device pixel with the face's uniform pop applied, and the distance to the face edge */
  local(x: number, y: number, ch: Ch = this.ch): [number, number, number] {
    const sc = 1 + ch.pop, lx = (x + .5 - this.cx) / this.dpr / sc, ly = (y + .5 - this.cy) / this.dpr / sc;
    return [lx, ly, this.sdf(lx, ly) * sc];
  }
  /** march from the centre to the face edge along angle a (css px) */
  edgeR(a: number) { let rb = 0; while (this.sdf(rb * Math.cos(a), rb * Math.sin(a)) < 0 && rb < this.size) rb += .05; return rb; }

  /** flare reach (css px beyond the face edge) at angle a: solar-flare lobes, seeded per agent */
  flareAt(a: number, ch: Ch, amount = 1) {
    const L = this.look; let f = 0;
    for (let i = 0; i < L.lobes; i++) {
      const w = 2 * Math.PI * ch.hop * L.lobeRate[i] + L.lobePhase[i];
      const ai = L.lobeAngle[i] + .3 * Math.sin(w), amp = L.lobeAmp[i] * (.7 + .3 * Math.sin(w + 1.3));
      const d = Math.abs(((a - ai) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) / L.lobeWidth[i];
      f = Math.max(f, amp * (d < 1 ? 1 - d * d : 0));
    }
    return f * this.maxFlare * amount * ch.flareGain;
  }

  glyph(chr: string, x0: number, y0: number, k: number, c: Rgb, a = 1) {
    const g = F35[chr]; if (!g) return;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === '1')
      for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) { const X = x0 + i * k + u, Y = y0 + j * k + v; if (X >= 0 && Y >= 0 && X < this.W && Y < this.H) this.put(Y * this.W + X, c, a, true); }
  }
}
export const glyphScaleFor = (size: number, glyphs: boolean, override: number | null = null) => override ?? (glyphs ? (size <= 20 ? 1 : 2) : 1);
