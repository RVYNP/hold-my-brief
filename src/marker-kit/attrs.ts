// Typed views of each layer's attributes (what `resolveAttrs<T>` returns). Keep in step with schema.ts.
import type { EaseName } from './util';
import type { MotionPreset, RingForm, TailLayout } from './schema';

export interface PaletteAttrs { mark: string | null; inkStep: number; shift: number | null; accentLift: number | null; accentChroma: number; lineMix: number | null }
export interface MotionAttrs {
  preset: MotionPreset; travel: number | null; ease: EaseName | null; fadeIn: number | null; cardIn: number | null; cardOut: number | null; arriving: number | null;
  acting: number | null; idleStep: number | null; idlePeriod: number; idleSteps: number; breathe: number | null; ringFloor: number; tuck: number | null;
  actBandEnd: number; actTuckStart: number; arriveBlink: 'none' | 'single' | 'double'; blinkDelay: number; blinkDur: number; blinkGap: number;
  idleTurn: number; listenDepth: number; actPunch: number; actTurn: number; arriveShrink: number;
}
export interface CardAttrs { enabled: boolean; placement: 'below' | 'right' | 'left'; gap: number; width: number; lag: number; span: number | null; scaleFrom: number; origin: 'marker' | 'center' }
export type FoilStyle = 'sheen' | 'holo' | 'metallic' | 'prism' | 'glitter';
export interface SurfaceAttrs {
  method: 'blue' | 'bayer4' | 'bayer8' | null; cell: number; glow: number; glowRadius: number; scanlines: number;
  foil: number; foilWidth: number; foilStyle: FoilStyle; foilScope: 'face' | 'all'; foilIdle: number; foilSparkle: number; trail: boolean;
}
export type FaceShape = 'squircle' | 'diamond' | 'hex' | 'oct' | 'pill' | 'shield';
export interface FaceAttrs {
  style: 'seal' | 'sticker'; shape: FaceShape; radius: number; fill: 'gradient' | 'flat' | 'swirl' | 'ascii'; gradAngle: number | null;
  rim: boolean; listenRing: boolean; stripes: boolean; flare: number; bevel: number; elevation: number; shadow: boolean;
}
export interface SymbolAttrs {
  text: string | null; render: 'cells' | 'vector' | 'ascii'; fit: number; colour: 'auto' | 'light' | 'dark'; minContrast: number; tones: '3' | '4';
  shadow: 'registration' | 'none'; shadowSlip: number; clear: number; blink: boolean;
}
export interface RingAttrs {
  form: RingForm; fold: number | null; fold2: number | null; secondFold: boolean; phase: number | null;
  reach: number; smallReach: number | null; rings: number; pleats: number; depth: number; softness: number; bloom: number; bloomStaggerMs: number | null;
  listenBreath: number; sweepMode: 'phase' | 'screen-cw' | 'screen-ccw' | 'split'; sweepOriginDeg: number;
  counterTurn: boolean; veins: boolean; dotRing: boolean;
  edge: 'line' | 'soft' | 'none'; pleatTone: 'shade' | 'ink1'; tonePolarity: 'face' | 'brighter'; toneStep: number | null; tipStart: number;
  lineWidth: number; lace: boolean; amplitude: number | null; ratio: number; chordPoints: number; chordSkip: number; oculi: number;
  glyphScale: number | null; sparks: boolean; sparksOnly: boolean; frame: boolean; gap: number; text: string | null;
}
export interface TailAttrs {
  layout: TailLayout; show: 'always' | 'moving'; hold: number; minSize: number; length: number;
  count: number | null; angle: number | null; spread: number | null; width: number | null; twist: number | null; flutter: number | null; waveFrom: number | null; sway: number | null;
}
