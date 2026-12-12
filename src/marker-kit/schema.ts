// The attribute schema: one table drives validation and defaults.
// A marker is a recipe: an ordered stack of typed layers, each with typed, ranged attributes.
// `auto` attributes accept `null`: "derive it" (from the kind's seed, the layer form or the motion preset).

export type AttrType = 'number' | 'int' | 'enum' | 'bool' | 'color' | 'text';
export type AttrValue = number | string | boolean | null;
export interface Option { value: string; label: string }
export interface AttrDef {
  key: string; type: AttrType; label: string; group: string; default: AttrValue;
  min?: number; max?: number; step?: number; options?: Option[];
  /** null = derived value (seed / layout default / preset default) */
  auto?: boolean; autoLabel?: string;
  /** ring layers: the forms this attribute applies to (omitted = all forms) */
  forms?: string[];
  /** only meaningful when another attribute has one of these values */
  when?: { key: string; in: (string | number | boolean)[] };
  help?: string;
}
export type LayerType = 'palette' | 'motion' | 'card' | 'surface' | 'face' | 'symbol' | 'ring' | 'tails';
export interface LayerDef { type: LayerType; label: string; paints: boolean; blurb: string; attrs: AttrDef[] }

const o = (...pairs: [string, string][]): Option[] => pairs.map(([value, label]) => ({ value, label }));
const num = (key: string, label: string, group: string, def: AttrValue, min: number, max: number, step: number, x: Partial<AttrDef> = {}): AttrDef => ({ key, type: 'number', label, group, default: def, min, max, step, ...x });
const int = (key: string, label: string, group: string, def: AttrValue, min: number, max: number, x: Partial<AttrDef> = {}): AttrDef => ({ key, type: 'int', label, group, default: def, min, max, step: 1, ...x });
const bool = (key: string, label: string, group: string, def: boolean, x: Partial<AttrDef> = {}): AttrDef => ({ key, type: 'bool', label, group, default: def, ...x });
const sel = (key: string, label: string, group: string, def: string, options: Option[], x: Partial<AttrDef> = {}): AttrDef => ({ key, type: 'enum', label, group, default: def, options, ...x });

// ---- ring forms ------------------------------------------------------------------------------------------------------------------------
export const ringForms = [
  ['pleated', 'Pleated petals (14c): a ring of folded pleats, light and shade alternating'],
  ['rounded', 'Rounded petals (14a): broad soft petals, three rings'],
  ['lancet', 'Lancet petals: pointed vesica petals'],
  ['petals2', 'Petals II (Round 12): three rings, veins, tip gradients, dot ring'],
  ['petals', 'Petals (Round 11): layered petal rings, bloom and counter-turn'],
  ['compass', 'Compass rosette: overlapping circles through the centre, on the face'],
  ['rosewindow', 'Rose window: a ring of touching oculi outside the face'],
  ['hankin', 'Hankin star: nested n-fold stars, kite petals, on the face'],
  ['chord', 'Chord rosette: string-art envelope, on the face'],
  ['guilloche', 'Guilloché: banknote line-work on the face, lace border outside'],
  ['asciirose', 'ASCII rose I: petals in oriented characters, two rings'],
  ['asciirose2', 'ASCII rose II: two interleaved roses, inner frame, sparks'],
  ['braillerose', 'Braille rose: oriented-glyph outline, braille dot fill'],
  ['corona', 'Glyph corona: characters round the face (ramp by flare)'],
  ['rim', 'Rim stroke + orbit dots (the corona II backing)'],
  ['ringtext', 'Ring text: the agent name as microprint on counter-turning rings'],
] as const;
export type RingForm = typeof ringForms[number][0];
const PETALS = ['pleated', 'rounded', 'lancet', 'petals2'];
const GLYPHS = ['asciirose', 'asciirose2', 'braillerose', 'corona'];
const FOLDS = ['pleated', 'rounded', 'lancet', 'petals2', 'petals', 'compass', 'rosewindow', 'hankin', 'chord', 'guilloche', 'asciirose', 'asciirose2', 'braillerose', 'rim', 'ringtext'];

export const tailLayouts = [
  ['v', 'V tails: two short splayed tails, stiff at the knot'],
  ['bookmark', 'Bookmark: one wide off-centre tail that sways'],
  ['bow', 'Bow tails: two tails splayed wide, cloth shown by light'],
  ['cloth', 'Cloth ribbon: one ribbon that waves, twists and shows its reverse'],
  ['chars', 'Character ribbon: the cloth sampled in ASCII characters'],
  ['flat', 'Flat ribbon (Round 10): dithered gradient with a swallowtail'],
  ['wave', 'Wave ribbon (Round 11): a travelling wave, folds lit and shaded'],
  ['typed', 'Typed ribbon: typed in the UI monospace'],
  ['none', 'None'],
] as const;
export type TailLayout = typeof tailLayouts[number][0];

export const motionPresets = [['snap', 'snap (14c): 0.45 s travel, out-quart, tuck 0.4 s'], ['snapper', 'snapper: 0.3 s travel'], ['r4', 'r4: Round 4 arrival, 0.9 s'], ['slowTuck', 'slowTuck: 0.9 s travel, tuck 0.3 s'], ['seal', 'seal (Rounds 10-12): springs, overshoot, blink']] as const;
export type MotionPreset = typeof motionPresets[number][0];
const EASES = o(['outCubic', 'out cubic'], ['outQuart', 'out quart'], ['outQuint', 'out quint'], ['outExpo', 'out expo'], ['inOutCubic', 'in-out cubic'], ['linear', 'linear']);

export const layerDefs: Record<LayerType, LayerDef> = {
  palette: {
    type: 'palette', label: 'Palette', paints: false, blurb: 'Agent mark colour to base, ink 1, ink 2, accent and line.',
    attrs: [
      { key: 'mark', type: 'color', label: 'Mark colour', group: 'Colour', default: null, auto: true, autoLabel: 'agent default', help: 'One colour in; light and dark marks derive from it (markPair).' },
      num('inkStep', 'Ink step (OKLCH L)', 'Tones', .07, .02, .14, .01, { help: 'ink 1 = mark ± step, ink 2 = mark ± 2 steps; ink moves away from the ground.' }),
      num('shift', 'Second-hue shift (rad)', 'Second hue', null as unknown as number, -3.14, 3.14, .05, { auto: true, autoLabel: 'seeded (±.95 by kind)' }),
      num('accentLift', 'Accent lightness', 'Second hue', null as unknown as number, -.2, .2, .01, { auto: true, autoLabel: 'dark −.04 / light +.02' }),
      num('accentChroma', 'Accent min chroma', 'Second hue', .12, .02, .3, .01),
      num('lineMix', 'Line darkness', 'Tones', null as unknown as number, .2, 1, .01, { auto: true, autoLabel: 'dark .82 / light .7' }),
    ],
  },
  motion: {
    type: 'motion', label: 'Motion', paints: false, blurb: 'Preset plus overridable timings and per-state amplitudes.',
    attrs: [
      sel('preset', 'Preset', 'Preset', 'snap', o(...motionPresets.map(([v, l]) => [v, l] as [string, string]))),
      num('travel', 'Travel (s)', 'Arrival', null as unknown as number, .1, 2, .01, { auto: true, autoLabel: 'preset' }),
      sel('ease', 'Ease', 'Arrival', null as unknown as string, EASES, { auto: true, autoLabel: 'preset' }),
      num('fadeIn', 'Fade in (s)', 'Arrival', null as unknown as number, 0, .5, .01, { auto: true, autoLabel: 'preset' }),
      num('cardIn', 'Card window start (s)', 'Arrival', null as unknown as number, 0, 2, .01, { auto: true, autoLabel: 'preset' }),
      num('cardOut', 'Card window end (s)', 'Arrival', null as unknown as number, 0, 2.5, .01, { auto: true, autoLabel: 'preset' }),
      num('arriving', 'Arriving length (s)', 'Arrival', null as unknown as number, .3, 3, .01, { auto: true, autoLabel: 'preset + travel change' }),
      num('acting', 'Acting beat (s)', 'Acting', null as unknown as number, .2, 1.5, .01, { auto: true, autoLabel: 'preset' }),
      num('actBandEnd', 'Stripe sweep end (× acting)', 'Acting', .85, .35, 1, .05, { help: 'Fraction of the acting beat over which stripes cross the face (0.45 for terse Codex).' }),
      num('actTuckStart', 'Acting tail tuck start (× acting)', 'Acting', .5, .25, .85, .01, { help: 'Fraction of the acting beat when tails start tucking back (0.73 = 0.40 s on snap).' }),
      num('idleStep', 'Idle step ease (s)', 'Idle', null as unknown as number, .1, 1.2, .01, { auto: true, autoLabel: 'preset' }),
      num('idlePeriod', 'Idle loop (s)', 'Idle', 4.8, 2, 12, .1),
      int('idleSteps', 'Idle steps per loop', 'Idle', 4, 1, 8, { help: '4 = quarter-loop steps; 2 = calmer half-cadence (omp quiet).' }),
      num('breathe', 'Breathing period (s)', 'Listening', null as unknown as number, 1, 6, .1, { auto: true, autoLabel: 'preset (2.4 s)' }),
      num('ringFloor', 'Listening ring floor', 'Listening', .55, .35, .8, .01, { help: 'Minimum dashed-ring density at the trough (0.65 keeps Claude always legible).' }),
      num('tuck', 'Tail tuck (s)', 'Tails', null as unknown as number, 0, 1, .01, { auto: true, autoLabel: 'preset', help: '0 = tails never tuck. Used when the tails layer shows them "while moving".' }),
      sel('arriveBlink', 'Arrival blink (r4/snap)', 'Arrival', 'none', o(['none', 'none'], ['single', 'single blink'], ['double', 'double blink (omp)']), { help: 'Whole-frame symbol blinks after landing at ≥30 px; off under Reduce Motion.' }),
      num('blinkDelay', 'Blink delay after land (s)', 'Arrival', .05, .02, .2, .01, { when: { key: 'arriveBlink', in: ['single', 'double'] } }),
      num('blinkDur', 'Blink off duration (s)', 'Arrival', .06, .04, .07, .01, { when: { key: 'arriveBlink', in: ['single', 'double'] }, help: 'Capped at 0.07 s so it reads as a blink, not a glitch.' }),
      num('blinkGap', 'Gap between blinks (s)', 'Arrival', .04, .03, .1, .01, { when: { key: 'arriveBlink', in: ['double'] } }),
      int('idleTurn', 'Idle turn (pleat steps per loop)', 'Amplitude', 1, 0, 3, { help: 'Whole steps keep the loop seamless.' }),
      num('listenDepth', 'Listening pulse depth', 'Amplitude', 1, 0, 1.5, .05),
      num('actPunch', 'Acting punch', 'Amplitude', 1, 0, 2, .05),
      num('actTurn', 'Acting turn (half-steps)', 'Amplitude', 1, 0, 3, .1),
      num('arriveShrink', 'Arrival start shrink', 'Amplitude', .4, 0, .8, .02, { help: 'r4 family: the geometry grows from 1 − shrink.' }),
    ],
  },
  card: {
    type: 'card', label: 'Reader card', paints: false, blurb: 'The card that unfolds beside the marker after it lands: timing and placement.',
    attrs: [
      bool('enabled', 'Show card', 'Card', true),
      sel('placement', 'Placement', 'Card', 'below', o(['below', 'under the marker'], ['right', 'right of the marker'], ['left', 'left of the marker'])),
      num('gap', 'Gap (px)', 'Card', 6, 0, 24, 1),
      num('width', 'Width (px)', 'Card', 52, 30, 120, 1, { help: 'The reading gutter allows 52 px.' }),
      num('lag', 'Delay after the preset window (s)', 'Timing', 0, -.3, .8, .01),
      num('span', 'Unfold length (s)', 'Timing', null as unknown as number, .05, 1, .01, { auto: true, autoLabel: 'preset window' }),
      num('scaleFrom', 'Start scale', 'Timing', .92, .5, 1, .01),
      sel('origin', 'Scale origin', 'Timing', 'marker', o(['marker', 'at the marker'], ['center', 'centre'])),
    ],
  },
  surface: {
    type: 'surface', label: 'Surface / effects', paints: true, blurb: 'Dither, glow, scanlines, foil sheen and the character trail.',
    attrs: [
      sel('method', 'Dither method', 'Dither', null as unknown as string, o(['blue', 'blue noise'], ['bayer4', 'Bayer 4'], ['bayer8', 'Bayer 8']), { auto: true, autoLabel: 'seeded per kind' }),
      int('cell', 'Dither cell (device px)', 'Dither', 1, 1, 4),
      num('glow', 'Glyph glow', 'Glow', 0, 0, 2, .05, { help: 'Blurs the glyph layer under itself (additive on dark, a tinted halo on light).' }),
      num('glowRadius', 'Glow radius (css px)', 'Glow', 1.1, .4, 3, .1),
      num('scanlines', 'Scanlines', 'Scanlines', 0, 0, .5, .01, { help: 'Every other device row of the face, darker by this share.' }),
      num('foil', 'Foil sheen', 'Foil', 0, 0, 1.5, .05, { help: 'Specular/holographic foil intensity across acting, landing and optional idle tilt.' }),
      sel('foilStyle', 'Foil finish', 'Foil', 'sheen', o(['sheen', 'classic sheen (white sweep)'], ['holo', 'holo (Balatro prismatic rainbow + hot core)'], ['metallic', 'metallic (double-band stamped foil + contrast dip)'], ['prism', 'prism (opalescent curved-edge iridescence)'], ['glitter', 'glitter (crystalline holo-flake sparkles)'])),
      sel('foilScope', 'Foil coverage', 'Foil', 'face', o(['face', 'face disc only'], ['all', 'whole medallion (face + moons + petals + tails)'])),
      num('foilWidth', 'Foil width', 'Foil', .14, .05, .5, .01),
      num('foilIdle', 'Idle / listen shimmer', 'Foil', 0, 0, 1, .05, { help: 'Living tilt-shimmer during idle & listening (static soft glint under Reduce Motion).' }),
      num('foilSparkle', 'Micro-glint sparkle', 'Foil', 0, 0, 1, .05, { help: 'Crisp 1-css-px specular glints along the highlight crest and bevel edge.' }),
      bool('trail', 'Character trail', 'Trail', false, { help: 'Characters left along the carried path (host draws it).' }),
    ],
  },
  face: {
    type: 'face', label: 'Face', paints: true, blurb: 'The medallion face: silhouette shape, fill tones, bevel and elevation.',
    attrs: [
      sel('style', 'Style', 'Shape', 'seal', o(['seal', 'seal (vector edge, dithered tones)'], ['sticker', 'sticker (css-pixel sprite, outline, drop shadow)'])),
      sel('shape', 'Silhouette', 'Shape', 'squircle', o(['squircle', 'squircle / circle (default)'], ['diamond', 'rounded diamond'], ['hex', 'rounded hexagon'], ['oct', 'rounded octagon (coin)'], ['pill', 'vertical capsule'], ['shield', 'heraldic shield crest'])),
      num('radius', 'Squircle radius', 'Shape', .404, .2, .5, .002, { when: { key: 'shape', in: ['squircle'] }, help: '0.404 matches the 45° squircle; 0.5 is a circle.' }),
      sel('fill', 'Fill', 'Fill', 'gradient', o(['gradient', 'dithered gradient'], ['flat', 'flat base'], ['swirl', 'paint swirl'], ['ascii', 'micro ASCII shading'])),
      num('gradAngle', 'Gradient direction (rad)', 'Fill', null as unknown as number, -3.14, 3.14, .02, { auto: true, autoLabel: 'seeded (lit from above)', when: { key: 'fill', in: ['gradient', 'ascii'] } }),
      num('bevel', 'Rim bevel', 'Depth', 0, 0, 1, .05, { help: 'Directional dithered highlight/shade along the face rim (uses exact SDF normals for faceted shapes).' }),
      num('elevation', 'Cast shadow (elevation)', 'Depth', 0, 0, 1, .05, { help: 'Casts a dithered contact shadow from the face onto the rings and tails behind it.' }),
      bool('rim', 'Dashed pixel rim (≥30 px)', 'Edge', true),
      bool('listenRing', 'Listening ring', 'Edge', true),
      bool('stripes', 'Acting stripes', 'Edge', true),
      num('flare', 'Solar flare reach', 'Flare', 0, 0, 1.5, .05, { help: 'Round 10 flare lobes beyond the edge; 0 = none.' }),
      bool('shadow', 'Drop shadow', 'Sticker', true, { when: { key: 'style', in: ['sticker'] } }),
    ],
  },
  symbol: {
    type: 'symbol', label: 'Symbol', paints: true, blurb: '1-2 graphemes, fitted, with the contrast rule.',
    attrs: [
      { key: 'text', type: 'text', label: 'Symbol (1-2 graphemes)', group: 'Glyph', default: null, auto: true, autoLabel: 'kind default' },
      sel('render', 'Render', 'Glyph', 'cells', o(['cells', 'whole cells (device px)'], ['vector', 'vector (smooth text)'], ['ascii', 'ASCII (3×5 characters)'])),
      num('fit', 'Fit', 'Glyph', 1, .5, 1.4, .02, { help: '× the box: 58 × 60 % (one), 80 × 60 % (two).' }),
      sel('colour', 'Colour rule', 'Colour', 'auto', o(['auto', 'auto (white or #14120f, best minimum contrast)'], ['light', 'white'], ['dark', '#14120f'])),
      num('minContrast', 'Target contrast', 'Colour', 4.5, 3, 7, .1, { help: '3:1 is the floor for a graphic, 4.5:1 the target.' }),
      sel('tones', 'Tones it must read on', 'Colour', '3', o(['3', 'base, ink 1, ink 2'], ['4', '+ accent (compass, swirl)'])),
      sel('shadow', 'Shadow', 'Glyph', 'registration', o(['registration', 'registration (second hue, +1)'], ['none', 'none'])),
      int('shadowSlip', 'Acting shadow slip (css px)', 'Glyph', 0, 0, 2, { when: { key: 'shadow', in: ['registration'] }, help: 'Extra offset while the acting stripe band crosses the centre (≥30 px only, static under Reduce Motion).' }),
      num('clear', 'Clear zone', 'Glyph', 1, 0, 3, .1, { help: '× 1 cell around the symbol stays the plain face tone.' }),
      bool('blink', 'Blink on arrival (seal motion)', 'Glyph', true),
    ],
  },
  ring: {
    type: 'ring', label: 'Ring', paints: true, blurb: 'The rosette: one layer type, many forms. Stack several.',
    attrs: [
      sel('form', 'Form', 'Form', 'pleated', o(...ringForms.map(([v, l]) => [v, l] as [string, string]))),
      int('fold', 'Fold n', 'Fold', null as unknown as number, 3, 12, { auto: true, autoLabel: 'seeded (omp 6, claude 8, codex 5, cursor 7, other 9, unknown 4)', forms: FOLDS }),
      int('fold2', 'Second fold', 'Fold', null as unknown as number, 3, 14, { auto: true, autoLabel: 'seeded (n + 1…3)', forms: ['pleated', 'rounded', 'lancet', 'petals2', 'asciirose2', 'braillerose'], help: 'Used by the inner ring when "Use second fold" is on.' }),
      bool('secondFold', 'Use second fold', 'Fold', false, { forms: ['pleated', 'rounded', 'lancet', 'petals2', 'asciirose2', 'braillerose'] }),
      num('phase', 'Phase (rad)', 'Fold', null as unknown as number, 0, 6.28, .05, { auto: true, autoLabel: 'seeded', forms: FOLDS }),
      num('reach', 'Reach', 'Shape', 1, .3, 2, .01, { forms: [...PETALS, 'petals', 'rosewindow'], help: 'Scales ring heights. The 14 rounds used 1.15.' }),
      num('smallReach', 'Small-size reach (≤20 px)', 'Shape', null as unknown as number, .85, 1.25, .01, { auto: true, autoLabel: 'same as reach', forms: [...PETALS, 'petals'], help: 'Optional reach cap at 18/20 px (1.00 clears a 30 px rail without shrinking 30/34 px).' }),
      int('rings', 'Rings', 'Shape', 3, 1, 3, { forms: [...PETALS, 'petals', 'corona', 'ringtext'] }),
      int('pleats', 'Pleats per fold', 'Shape', 4, 1, 8, { forms: ['pleated'], help: 'The pleat ring has pleats × n folds (small sizes use half).' }),
      num('depth', 'Pleat depth', 'Shape', .2, 0, .6, .01, { forms: ['pleated'], help: 'Edge profile 1 − depth + depth·|cos|.' }),
      num('softness', 'Petal softness', 'Shape', 1, .3, 3, .05, { forms: ['rounded', 'lancet', 'petals2'], help: 'Multiplies the petal profile exponent.' }),
      num('bloom', 'Bloom on acting', 'Shape', 1, 0, 2, .05, { forms: [...PETALS, 'petals'] }),
      num('bloomStaggerMs', 'Bloom stagger (ms / pleat)', 'Motion', null as unknown as number, 0, 20, .5, { auto: true, autoLabel: 'preset (8.25 ms)', forms: PETALS, help: 'Per-pleat acting bloom stagger in ms (5 ms for terse Codex).' }),
      num('listenBreath', 'Listening breath', 'Motion', .22, .1, .3, .01, { forms: PETALS, help: 'Outer ring expansion on listening pulse (0.22 default, 0.28 Claude, 0.15 Codex).' }),
      sel('sweepMode', 'Acting sweep order', 'Motion', 'phase', o(['phase', 'pleat index (default)'], ['screen-cw', 'clockwise from screen angle'], ['screen-ccw', 'counter-clockwise from screen angle'], ['split', 'two half-sweeps from origin']), { forms: PETALS }),
      num('sweepOriginDeg', 'Sweep origin (deg)', 'Motion', -150, -180, 180, 5, { forms: PETALS, when: { key: 'sweepMode', in: ['screen-cw', 'screen-ccw', 'split'] }, help: 'Screen angle from +x (−150° = 10 o’clock).' }),
      bool('counterTurn', 'Counter-turn rings', 'Shape', true, { forms: [...PETALS, 'petals'] }),
      bool('veins', 'Veins', 'Shape', true, { forms: ['rounded', 'lancet', 'petals2'] }),
      bool('dotRing', 'Dot ring', 'Shape', true, { forms: ['rounded', 'lancet', 'petals2'] }),
      sel('edge', 'Edge tone', 'Edge', 'line', o(['line', 'line colour'], ['soft', 'tone on tone (14)'], ['none', 'none']), { forms: [...PETALS, 'petals'] }),
      sel('pleatTone', 'Fold tone', 'Edge', 'shade', o(['shade', 'darkened tone'], ['ink1', 'ink 1 (14)']), { forms: ['pleated'] }),
      sel('tonePolarity', 'Light-mode ring tones', 'Edge', 'face', o(['face', 'follow face (darker on light)'], ['brighter', 'step brighter on light (warm amber)']), { forms: PETALS, help: 'Steps rosette pleats brighter on light scheme while face stays dark for ≥4.5:1 symbol contrast.' }),
      num('toneStep', 'Brighter tone step (OKLCH L)', 'Edge', null as unknown as number, .03, .1, .01, { auto: true, autoLabel: '0.05', forms: PETALS, when: { key: 'tonePolarity', in: ['brighter'] } }),
      num('tipStart', 'Pleat tip dither start', 'Edge', .72, .4, .9, .01, { forms: ['pleated'], help: 'Radial fraction where the second-hue tip dither begins (0.55 lets warm coral read on light amber).' }),
      num('lineWidth', 'Line width (device px)', 'Line', .55, .3, 2, .05, { forms: ['compass', 'hankin', 'chord', 'guilloche'] }),
      bool('lace', 'Lace border', 'Line', true, { forms: ['guilloche'] }),
      num('amplitude', 'Wave amplitude (css px)', 'Line', null as unknown as number, .4, 4, .1, { auto: true, autoLabel: 'size (0.9 / 1.6)', forms: ['guilloche'] }),
      num('ratio', 'Star ratio (contact angle)', 'Line', .5, .25, .8, .01, { forms: ['hankin'] }),
      int('chordPoints', 'Points per fold', 'Line', 4, 2, 8, { forms: ['chord'] }),
      num('chordSkip', 'Chord skip', 'Line', .3, .1, .5, .01, { forms: ['chord'] }),
      int('oculi', 'Oculi per fold', 'Line', 2, 1, 4, { forms: ['rosewindow'] }),
      int('glyphScale', 'Glyph scale', 'Glyphs', null as unknown as number, 1, 3, { auto: true, autoLabel: '1 at ≤20 px, else 2', forms: GLYPHS }),
      bool('sparks', 'Sparks past the tips', 'Glyphs', true, { forms: ['asciirose2'] }),
      bool('sparksOnly', 'Sparks only (no rose)', 'Glyphs', false, { forms: ['asciirose2'], help: 'Drawn petals with ASCII tips and sparks.' }),
      bool('frame', 'Inner frame ring', 'Glyphs', true, { forms: ['asciirose2'] }),
      num('gap', 'Gap from the face (css px)', 'Glyphs', 0, 0, 6, .1, { forms: ['corona'], help: 'Corona II uses 1.8.' }),
      { key: 'text', type: 'text', label: 'Text', group: 'Glyphs', default: null, auto: true, autoLabel: 'agent name', forms: ['ringtext'] },
    ],
  },
  tails: {
    type: 'tails', label: 'Tails', paints: true, blurb: 'Ribbons or tails behind the marker, capped at 0.8 × size.',
    attrs: [
      sel('layout', 'Layout', 'Layout', 'v', o(...tailLayouts.map(([v, l]) => [v, l] as [string, string]))),
      sel('show', 'Visible', 'Visibility', 'moving', o(['always', 'always'], ['moving', 'only while moving: hold, then tuck'])),
      num('hold', 'Hold after landing (s)', 'Visibility', .2, 0, 1, .01, { when: { key: 'show', in: ['moving'] } }),
      int('minSize', 'Hidden below (px)', 'Visibility', 30, 18, 40, { help: 'At 18/20 px the tails are hidden.' }),
      num('length', 'Length (× size)', 'Shape', .8, .1, .8, .01, { help: 'Capped at 0.8 × size. A host placement can shorten it.' }),
      int('count', 'Tails', 'Shape', null as unknown as number, 1, 3, { auto: true, autoLabel: 'layout' }),
      num('angle', 'Splay angle (rad)', 'Shape', null as unknown as number, -1.4, 1.4, .01, { auto: true, autoLabel: 'layout' }),
      num('spread', 'Anchor offset (× size)', 'Shape', null as unknown as number, -.5, .5, .01, { auto: true, autoLabel: 'layout' }),
      num('width', 'Width (× size)', 'Shape', null as unknown as number, .08, .6, .01, { auto: true, autoLabel: 'layout' }),
      num('twist', 'Twist', 'Cloth', null as unknown as number, 0, 1.5, .02, { auto: true, autoLabel: 'layout' }),
      num('flutter', 'Flutter', 'Cloth', null as unknown as number, 0, 1.5, .02, { auto: true, autoLabel: 'layout' }),
      num('waveFrom', 'Wave starts at (× length)', 'Cloth', null as unknown as number, 0, .9, .01, { auto: true, autoLabel: 'layout' }),
      num('sway', 'Sway (rad)', 'Cloth', null as unknown as number, 0, .3, .01, { auto: true, autoLabel: 'layout' }),
    ],
  },
};

export const layerTypes = Object.keys(layerDefs) as LayerType[];
export const attrDef = (type: LayerType, key: string) => layerDefs[type].attrs.find(a => a.key === key);

/** Is this attribute relevant for the layer's current values (ring `forms`, `when`)? */
export function attrApplies(type: LayerType, def: AttrDef, attrs: Record<string, AttrValue>): boolean {
  if (def.forms && type === 'ring' && !def.forms.includes(String(attrs.form))) return false;
  if (def.when && !def.when.in.includes(attrs[def.when.key] as never)) return false;
  return true;
}
