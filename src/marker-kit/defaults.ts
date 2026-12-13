// Bundled default agent recipes (omp, claude, codex, cursor, other, unknown).
// Identical v: 1 schema to recipes exported from the Marker Kit builder.
import type { Recipe } from './recipe';

export const defaultRecipes: Record<string, Recipe> = {
  omp: {
    v: 1,
    name: 'h14c_2.1-holo',
    kind: 'omp',
    symbol: 'π',
    layers: [
      { id: 'palette', type: 'palette', attrs: { accentLift: -0.01, lineMix: 0.49, shift: -0.34 } },
      { id: 'motion', type: 'motion', attrs: { preset: 'r4', actPunch: 0.65, arriveShrink: 0.56, idlePeriod: 2, idleStep: 1.2, idleSteps: 2, listenDepth: 1.15, ringFloor: 0.41 } },
      { id: 'card', type: 'card', attrs: { gap: 11, lag: -0.07, width: 76 } },
      { id: 'surface', type: 'surface', attrs: { foil: 1.15, foilWidth: 0.28, foilStyle: 'holo', foilScope: 'all', foilIdle: 0.55, foilSparkle: 0.55, glow: 0.05, glowRadius: 0.4, method: 'bayer8' } },
      { id: 'ring-moons', type: 'ring', attrs: { form: 'rosewindow', fold: 3, phase: 1.1, reach: 0.44 } },
      { id: 'ring-braille', type: 'ring', attrs: { form: 'braillerose', fold: 5, fold2: 11, glyphScale: 1, phase: 2.35 } },
      { id: 'face', type: 'face', attrs: { bevel: 0.6, elevation: 0.55, flare: 1.1, radius: 0.5 } },
      { id: 'symbol', type: 'symbol', attrs: { fit: 0.66, render: 'vector' } },
    ],
  },
  claude: {
    v: 1,
    name: 'heart_holo',
    kind: 'claude',
    symbol: null,
    layers: [
      { id: 'palette', type: 'palette', attrs: { accentChroma: 0.18, accentLift: 0.1, inkStep: 0.05 } },
      { id: 'motion', type: 'motion', attrs: { preset: 'snap', actBandEnd: 0.5, actTuckStart: 0.47, arriveBlink: 'single', blinkDelay: 0.08, ringFloor: 0.56, travel: 0.62, tuck: 0.4 } },
      { id: 'card', type: 'card', attrs: { gap: 20, width: 30 } },
      { id: 'surface', type: 'surface', attrs: { foil: 1.15, foilWidth: 0.28, foilStyle: 'holo', foilScope: 'all', foilIdle: 0.55, foilSparkle: 0.55 } },
      { id: 'tails', type: 'tails', attrs: { layout: 'bookmark', length: 0.76, show: 'moving' } },
      { id: 'ring-pleat', type: 'ring', attrs: { form: 'pleated', edge: 'soft', pleatTone: 'ink1', reach: 1.08, smallReach: 0.96 } },
      { id: 'ring-braille', type: 'ring', attrs: { form: 'braillerose', frame: false, glyphScale: 1, sparks: true } },
      { id: 'face', type: 'face', attrs: { shape: 'shield', bevel: 0.9, elevation: 0.95, gradAngle: 1.54, listenRing: false } },
      { id: 'symbol', type: 'symbol', attrs: { fit: 0.5 } },
    ],
  },
  codex: {
    v: 1,
    name: 'h14c_grad2',
    kind: 'codex',
    symbol: null,
    layers: [
      { id: 'palette', type: 'palette', attrs: { mark: '#b55f00', accentChroma: 0.16, accentLift: -0.07, lineMix: 0.58, shift: -0.54 } },
      { id: 'motion', type: 'motion', attrs: { preset: 'snap' } },
      { id: 'card', type: 'card', attrs: { gap: 12 } },
      { id: 'surface', type: 'surface', attrs: { trail: true } },
      { id: 'tails', type: 'tails', attrs: { layout: 'v', show: 'moving' } },
      { id: 'ring-ascii', type: 'ring', attrs: { form: 'asciirose2', fold: 3, fold2: 3, glyphScale: 1 } },
      { id: 'ring-compass', type: 'ring', attrs: { form: 'compass', fold: 3, lineWidth: 0.3 } },
      { id: 'ring-corona', type: 'ring', attrs: { form: 'corona', fold: 3, gap: 3.2, glyphScale: 1, rings: 1 } },
      { id: 'face', type: 'face', attrs: { shape: 'diamond', gradAngle: 0.28, listenRing: false } },
      { id: 'symbol', type: 'symbol', attrs: { clear: 0.8, fit: 0.74, shadowSlip: 1 } },
    ],
  },
  cursor: {
    v: 1,
    name: 'icon_moneytest',
    kind: 'cursor',
    symbol: null,
    layers: [
      { id: 'palette', type: 'palette', attrs: { accentChroma: 0.09, accentLift: 0.01, inkStep: 0.04, lineMix: 0.61, shift: 1.16 } },
      { id: 'motion', type: 'motion', attrs: { preset: 'snap' } },
      { id: 'card', type: 'card', attrs: {} },
      { id: 'surface', type: 'surface', attrs: { foil: 1.2, foilWidth: 0.42, foilStyle: 'holo', foilScope: 'all', foilIdle: 0.35, method: 'bayer8' } },
      { id: 'tails', type: 'tails', attrs: { layout: 'v', show: 'moving' } },
      { id: 'ring-chord', type: 'ring', attrs: { form: 'chord', fold: 9, chordSkip: 0.41, lineWidth: 0.3, phase: 3.8 } },
      { id: 'ring-braille', type: 'ring', attrs: { form: 'braillerose', fold: 3, fold2: 3, glyphScale: 1 } },
      { id: 'face', type: 'face', attrs: { shape: 'diamond' } },
      { id: 'symbol', type: 'symbol', attrs: { clear: 0, fit: 0.7, minContrast: 4.8, shadowSlip: 1 } },
    ],
  },
  other: {
    v: 1,
    name: 'h14c_2.1-other-holo',
    kind: 'other',
    symbol: null,
    layers: [
      { id: 'palette', type: 'palette', attrs: { accentLift: 0.02, lineMix: 0.49, shift: -0.65 } },
      { id: 'motion', type: 'motion', attrs: { preset: 'r4', actPunch: 0.65, arriveShrink: 0.56, idlePeriod: 2, idleStep: 1.2, idleSteps: 2, listenDepth: 1.15, ringFloor: 0.41, travel: 0.78 } },
      { id: 'card', type: 'card', attrs: { gap: 11, lag: -0.07, width: 76 } },
      { id: 'surface', type: 'surface', attrs: { foil: 1.1, foilWidth: 0.28, foilStyle: 'holo', foilScope: 'all', foilIdle: 0.45, foilSparkle: 0.35, glow: 0.06, glowRadius: 0.4, method: 'bayer8' } },
      { id: 'ring-guil', type: 'ring', attrs: { form: 'guilloche', fold: 6, lace: true, lineWidth: 0.45 } },
      { id: 'ring-moons', type: 'ring', attrs: { form: 'rosewindow', fold: 3, oculi: 2, phase: 0.5, reach: 0.4 } },
      { id: 'ring-sparks', type: 'ring', attrs: { form: 'asciirose2', fold: 6, glyphScale: 1, sparksOnly: true, sparks: true, frame: false } },
      { id: 'face', type: 'face', attrs: { shape: 'oct', bevel: 0.65, elevation: 0.6, flare: 0.85 } },
      { id: 'symbol', type: 'symbol', attrs: { fit: 0.66, render: 'vector' } },
    ],
  },
  unknown: {
    v: 1,
    name: 'h14c_2.1-unknown',
    kind: 'unknown',
    symbol: null,
    layers: [
      { id: 'palette', type: 'palette', attrs: { accentLift: -0.01, lineMix: 0.49, shift: -0.25 } },
      { id: 'motion', type: 'motion', attrs: { preset: 'r4', actPunch: 0.55, arriveShrink: 0.56, idlePeriod: 2, idleStep: 1.2, idleSteps: 2, listenDepth: 0.85, ringFloor: 0.41 } },
      { id: 'card', type: 'card', attrs: { gap: 11, lag: -0.07, width: 76 } },
      { id: 'surface', type: 'surface', attrs: { foil: 0.75, foilWidth: 0.28, foilStyle: 'prism', foilScope: 'all', foilIdle: 0.35, glow: 0.04, glowRadius: 0.4, method: 'bayer8' } },
      { id: 'ring-moons', type: 'ring', attrs: { form: 'rosewindow', fold: 4, oculi: 1, phase: 0.78, reach: 0.38 } },
      { id: 'ring-braille', type: 'ring', attrs: { form: 'braillerose', fold: 4, glyphScale: 1, frame: false, sparks: false, phase: 0.4 } },
      { id: 'face', type: 'face', attrs: { bevel: 0.5, elevation: 0.45, flare: 0.7, radius: 0.45 } },
      { id: 'symbol', type: 'symbol', attrs: { fit: 0.66, render: 'vector' } },
    ],
  },
};

/** Default recipe for `kind`: its exact bundled recipe when known, else `other` with `kind` preserved for seeding. */
export function defaultRecipeFor(kind: string): Recipe {
  const exact = defaultRecipes[kind];
  if (exact) return exact;
  return { ...defaultRecipes.other, kind };
}
