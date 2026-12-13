// A layer instance: built once per marker (per size/dpr/scheme) from its recipe layer, painted every frame.
import type { Raster } from './engine';
import type { Layer } from './recipe';
import type { SurfaceAttrs } from './attrs';

export interface LayerInst {
  /** every frame, before any layer paints: register hooks (face-tone patterns, tail rules) */
  prepare?(R: Raster): void;
  /** pixel painting into the raster, in stack order (skipped when Effects are off, except face and symbol) */
  paint?(R: Raster): void;
  /** after every layer has painted: whole-raster effects (scanlines, foil) */
  post?(R: Raster): void;
  /** vector painting on the output canvas after the raster and its glow (device px, origin at the canvas top-left) */
  overlay?(R: Raster, ctx: CanvasRenderingContext2D): void;
}
export type Factory = (R: Raster, layer: Layer) => LayerInst;
export const surfaceOff: SurfaceAttrs = { method: null, cell: 1, glow: 0, glowRadius: 1.1, scanlines: 0, foil: 0, foilWidth: .14, foilStyle: 'sheen', foilScope: 'face', foilIdle: 0, foilSparkle: 0, trail: false };
