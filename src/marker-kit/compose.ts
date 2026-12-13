// The composer: builds a marker from a recipe for one size / dpr / scheme and paints it for a state and time.
// Rules: Reduce Motion freezes the clock and uses the held frames; Effects off draws only the flat face and symbol;
// 18/20 px rings use their small constructions and tails are hidden below their `minSize`.
import { normaliseSymbol, symbolFor, type Rgb, type Scheme, type State } from './base';
import type { FaceAttrs, MotionAttrs, PaletteAttrs, RingAttrs, SurfaceAttrs, TailAttrs } from './attrs';
import { Raster } from './engine';
import type { LayerInst } from './layer';
import { createFace, facePad } from './layers/face';
import { createRing, ringPad } from './layers/ring';
import { createSurface, glowDraw } from './layers/surface';
import { createSymbol } from './layers/symbol';
import { createTails, isCloth } from './layers/tails';
import { channelsFor, loops, rest, resolveMotion, type Ch, type Timings, type TailRule } from './motion';
import { resolvePalette } from './palette';
import { defaultsFor, resolveAttrs, type Layer, type Recipe } from './recipe';
import { resolveSeeds, resolveSibling } from './seeds';
import { paintTrail } from './trail';
import { mod } from './util';

export interface MarkerOptions {
  size: number; dpr: number; scheme: Scheme;
  /** Settings -> Effects off: the flat face and symbol only */
  effects?: boolean;
  /** Reduce Motion: frozen clock, held frames */
  reduced?: boolean;
  /** host space below the face for tails, css px (default: the tails layer's length × size) */
  ribbon?: number;
  /** direction the host carries the marker on arrival (radians, screen y down); tails stream the other way */
  carryDir?: number;
  /** overrides the recipe's symbol */
  symbol?: string;
  /** overrides the palette's mark colour */
  mark?: Rgb;
  /** deterministic sibling offset (0 = primary, 1+ = phase/tabSide shifted) */
  siblingIndex?: number;
  /** terminal name / pid for look variation */
  terminal?: string;
  pid?: number;
}

interface Inst { type: Layer['type']; inst: LayerInst }
const attrsOf = <T>(r: Recipe, type: Layer['type']): T => { const l = r.layers.find(x => x.type === type && x.visible !== false); return (l ? resolveAttrs<T>(l) : defaultsFor(type)) as unknown as T; };

export class Marker {
  readonly R: Raster; readonly timings: Timings; readonly durations: Record<State, number>;
  readonly face: FaceAttrs; readonly surface: SurfaceAttrs; readonly tails?: TailAttrs;
  readonly symbolText: string;
  private insts: Inst[] = []; private rule: TailRule; private foilOn: boolean;
  private img: ImageData; private gimg: ImageData; private gcan: HTMLCanvasElement; private gctx: CanvasRenderingContext2D;

  constructor(readonly recipe: Recipe, readonly o: MarkerOptions) {
    const { size, dpr, scheme } = o, kind = recipe.kind;
    if (!recipe.layers.some(l => l.type === 'face' && l.visible !== false)) throw new Error('a marker needs a visible face layer');
    const seeds = resolveSibling(resolveSeeds(kind, recipe.seed, o.terminal ?? '', o.pid ?? 0), o.siblingIndex ?? 0);
    const pal = resolvePalette(attrsOf<PaletteAttrs>(recipe, 'palette'), kind, scheme, seeds.look, o.mark);
    this.timings = resolveMotion(attrsOf<MotionAttrs>(recipe, 'motion'));
    this.durations = this.timings.dur;
    this.surface = attrsOf<SurfaceAttrs>(recipe, 'surface'); this.face = attrsOf<FaceAttrs>(recipe, 'face');
    this.foilOn = this.surface.foil > 0;
    this.symbolText = normaliseSymbol(o.symbol ?? '') || normaliseSymbol(recipe.symbol ?? '') || symbolFor(kind);

    // tails: active when a visible tails layer has a layout, the size reaches its minSize, and a host or layer length leaves room
    const tl = recipe.layers.find(l => l.type === 'tails' && l.visible !== false);
    const ta = tl ? resolveAttrs<TailAttrs>(tl) : undefined;
    const hostPx = o.ribbon ?? (ta ? Math.ceil(ta.length * size) : 0);
    const tailsOn = !!ta && ta.layout !== 'none' && size >= ta.minSize && hostPx > 0;
    if (tailsOn) this.tails = ta;
    this.rule = { moving: !!ta && ta.show === 'moving', tuck: ta && ta.show === 'moving' ? (this.timings.tuck || .3) : 0, hold: ta?.hold ?? .2 };

    // canvas geometry (css px of padding): the face's own, each ring's, and room for cloth tails swung out sideways
    const maxFlare = size <= 20 ? 3 : 5.5;
    let padCss = facePad({ maxFlare }, this.face);
    for (const l of recipe.layers) if (l.type === 'ring' && l.visible !== false) padCss = Math.max(padCss, ringPad(resolveAttrs<RingAttrs>(l), size));
    if (tailsOn && isCloth(ta!.layout)) padCss = Math.max(padCss, (Math.min(hostPx, ta!.length * size, size * .8) + size / 2) * .85);
    const pad = Math.ceil(padCss), ribbonPx = tailsOn ? hostPx : 0;

    this.R = new Raster({
      size, dpr, pad, ribbonPx, scheme, kind, look: seeds.look, pal, fold: seeds.fold, fold2: seeds.fold2, phase: seeds.phase, timings: this.timings,
      method: this.surface.method ?? seeds.look.method, cell: this.surface.cell, radius: this.face.radius, faceShape: this.face.shape, symbol: this.symbolText, surf: this.surface,
    });
    this.R.carryDir = o.carryDir ?? -Math.PI / 4;
    this.R.tails = { active: false, ribbon: 0, moving: this.rule.moving, tuck: this.rule.tuck, hold: this.rule.hold };

    for (const l of recipe.layers) {
      if (l.visible === false) continue;
      const R = this.R;
      switch (l.type) {
        case 'face': this.insts.push({ type: 'face', inst: createFace(R, l) }); break;
        case 'symbol': this.insts.push({ type: 'symbol', inst: createSymbol(R, l, this.symbolText) }); break;
        case 'ring': this.insts.push({ type: 'ring', inst: createRing(R, l) }); break;
        case 'tails': if (tailsOn && l === tl) this.insts.push({ type: 'tails', inst: createTails(R, l) }); break;
        case 'surface': this.insts.push({ type: 'surface', inst: createSurface(R, l) }); break;
        default: break;
      }
    }
    const { W, H } = this.R;
    this.gcan = document.createElement('canvas'); this.gcan.width = W; this.gcan.height = H;
    this.gctx = this.gcan.getContext('2d')!;
    this.img = typeof ImageData !== 'undefined' ? new ImageData(W, H) : this.gctx.createImageData(W, H);
    this.gimg = typeof ImageData !== 'undefined' ? new ImageData(W, H) : this.gctx.createImageData(W, H);
  }
  get W() { return this.R.W; } get H() { return this.R.H; } get pad() { return this.R.pad; } get dpr() { return this.R.dpr; }
  get cssW() { return this.R.W / this.R.dpr; } get cssH() { return this.R.H / this.R.dpr; }
  /** rest centre of the face, device px */
  get cx() { return this.R.cx; } get cy() { return this.R.cy; }
  get hasTrail() { return this.surface.trail; }
  get contrast() { return this.R.sym ? { colour: this.R.sym.colour, ratio: this.R.sym.ratio, shown: this.R.sym.shown } : undefined; }

  /** channels for a state at time t (before the face/tails adjust them) */
  channels(state: State, t: number): Ch {
    const { o, face } = this, fx = o.effects !== false;
    const ch = fx ? channelsFor(state, t, this.R.look, !!o.reduced, this.timings, this.rule, this.foilOn) : rest();
    if (this.timings.r4 && !this.R.big) ch.symbolOn = true;
    const sticker = face.style === 'sticker';
    if (!sticker) { ch.tilt = 0; ch.bob = 0; ch.lift = 0; ch.shake = [0, 0]; }
    if (!this.foilOn) ch.sheen = -1;
    if (sticker || face.fill === 'swirl') { ch.band = -1; ch.bandGain = 0; }
    return ch;
  }

  paint(ctx: CanvasRenderingContext2D, state: State, t: number): Ch {
    const { R, o } = this, fx = o.effects !== false, reduced = !!o.reduced;
    const ch = this.channels(state, t);
    const period = this.durations[state] * (loops[state] ? R.look.tempo : 1);
    R.ch = ch; R.state = state; R.reduced = reduced; R.fx = fx; R.time = reduced ? 0 : loops[state] ? mod(t, period) / period : t;
    R.faceTone = undefined; R.stickerSymbol = false; R.sticker = false;
    R.tails = { active: false, ribbon: 0, moving: this.rule.moving, tuck: this.rule.tuck, hold: this.rule.hold };
    for (const { inst } of this.insts) inst.prepare?.(R);
    R.clear();
    for (const { type, inst } of this.insts) if (fx || type === 'face' || type === 'symbol') inst.paint?.(R);
    if (fx) for (const { inst } of this.insts) inst.post?.(R);
    const d = this.img.data, g = this.gimg.data, C = R.C, A = R.A, GC = R.GC, GA = R.GA;
    for (let i = 0; i < A.length; i++) {
      d[i * 4] = C[i * 3]; d[i * 4 + 1] = C[i * 3 + 1]; d[i * 4 + 2] = C[i * 3 + 2]; d[i * 4 + 3] = A[i] * 255;
      g[i * 4] = GC[i * 3]; g[i * 4 + 1] = GC[i * 3 + 1]; g[i * 4 + 2] = GC[i * 3 + 2]; g[i * 4 + 3] = GA[i] * 255;
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, R.W, R.H); ctx.imageSmoothingEnabled = false;
    ctx.putImageData(this.img, 0, 0);
    if (fx && R.glyphUsed) {
      this.gctx.putImageData(this.gimg, 0, 0);
      if (R.surf.glow > 0) glowDraw(ctx, this.gcan, ch, R, R.surf.glow);
      ctx.drawImage(this.gcan, 0, 0);
    }
    if (fx) for (const { inst } of this.insts) inst.overlay?.(R, ctx);
    ctx.restore();
    return ch;
  }

  /** One composed frame with carry travel, Round 4 sideways arc, fade, and character trail. */
  compose(state: State, t: number, carry: [number, number] = [0, 0], landed = 1): HTMLCanvasElement {
    const { R, o } = this, dpr = R.dpr, [tx, ty] = carry;
    const own = document.createElement('canvas'); own.width = R.W; own.height = R.H;
    const ch = this.paint(own.getContext('2d')!, state, t);
    const moving = state === 'arriving' && o.effects !== false && !o.reduced;
    const p = state === 'arriving' ? (moving ? ch.travel : 1) : landed;
    const arc = R.r4 && moving ? Math.sin(p * Math.PI) * R.size * .6 : 0;
    const x = Math.round((p * tx + arc) * dpr), y = Math.round((-ty + p * ty) * dpr);
    const w = Math.round((this.cssW + tx) * dpr), h = Math.round((this.cssH - ty) * dpr);
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const wc = out.getContext('2d')!; wc.imageSmoothingEnabled = false;
    if (moving && this.hasTrail) paintTrail(wc, R, [R.cx, -ty * dpr + R.cy], [x + R.cx, y + R.cy], ch);
    wc.globalAlpha = ch.fade ?? 1; wc.drawImage(own, x, y); wc.globalAlpha = 1;
    return out;
  }
}
