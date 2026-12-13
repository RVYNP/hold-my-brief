// Ring layer dispatcher: one layer type, a `form` attribute choosing the construction.
import type { RingAttrs } from '../attrs';
import type { Raster } from '../engine';
import type { LayerInst } from '../layer';
import { resolveAttrs, type Layer } from '../recipe';
import type { RingForm } from '../schema';
import { createChord, createCompass, createGuilloche, createHankin } from './rings-pattern';
import { createCorona, createRingText, createRose1, createRose2 } from './rings-glyph';
import { createOculi, createPetals1, createPetals2, createRim, type RingCtx } from './rings-petals';

const glyphForms: RingForm[] = ['asciirose', 'asciirose2', 'braillerose', 'corona', 'rim'];
const petalForms: RingForm[] = ['pleated', 'rounded', 'lancet', 'petals2', 'petals', 'rosewindow'];

/** css px this ring needs beyond the face edge */
export function ringPad(a: RingAttrs, size: number): number {
  const small = size <= 20;
  const effReach = small && a.smallReach !== null ? a.smallReach : a.reach;
  if (glyphForms.includes(a.form)) return small ? 8 : 17;
  if (petalForms.includes(a.form)) return Math.ceil((small ? 6 : 14) * Math.max(1, effReach / 1.15));
  if (a.form === 'ringtext') return small ? 6 : 12;
  return 0;
}
export const ringIsGlyph = (form: RingForm) => glyphForms.includes(form);

export function createRing(R: Raster, layer: Layer): LayerInst {
  const a = resolveAttrs<RingAttrs>(layer);
  const n = a.fold ?? R.fold, c: RingCtx = { a, n, n2: a.fold2 ?? (a.fold !== null ? n + (R.fold2 - R.fold) : R.fold2), rph: a.phase ?? R.phase };
  switch (a.form) {
    case 'pleated': return createPetals2(R, c, 'pleat');
    case 'rounded': return createPetals2(R, c, 'round');
    case 'lancet': return createPetals2(R, c, 'lancet');
    case 'petals2': return createPetals2(R, c, 'legacy');
    case 'petals': return createPetals1(R, c);
    case 'rosewindow': return createOculi(R, c);
    case 'rim': return createRim(R, c);
    case 'compass': return createCompass(R, c);
    case 'hankin': return createHankin(R, c);
    case 'chord': return createChord(R, c);
    case 'guilloche': return createGuilloche(R, c);
    case 'asciirose': return createRose1(R, c);
    case 'asciirose2': return createRose2(R, c, false);
    case 'braillerose': return createRose2(R, c, true);
    case 'corona': return createCorona(R, c);
    case 'ringtext': return createRingText(R, c);
  }
}
