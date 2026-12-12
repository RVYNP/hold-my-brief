// Palette layer: the agent's mark colour to base / ink 1 / ink 2 / accent (second hue) / line.
import { fromOklch, toOklch, type Rgb, type Scheme, type SealLook } from './base';
import type { PaletteAttrs } from './attrs';
import { mix } from './util';
import { defaultMark, markFromHex } from './seeds';

export interface Palette { base: Rgb; ink1: Rgb; ink2: Rgb; accent: Rgb; line: Rgb; shadow: Rgb; mark: Rgb }

/** Configurable OKLCH lightness ink steps (0.07 reproduces agentPalette). Ink moves away from the ground; flips when there is no headroom. */
export function inkTones(mark: Rgb, scheme: Scheme, step: number): [Rgb, Rgb, Rgb] {
  const [L, C, H] = toOklch(mark);
  let sign = scheme === 'dark' ? 1 : -1;
  if (L + sign * 2 * step > .97 || L + sign * 2 * step < .05) sign = -sign;
  return [mark, fromOklch([L + sign * step, C, H]), fromOklch([L + sign * 2 * step, C, H])];
}

export function resolvePalette(a: PaletteAttrs, kind: string, scheme: Scheme, look: SealLook, markOverride?: Rgb): Palette {
  const mark = markOverride ?? (a.mark ? markFromHex(a.mark, scheme) : defaultMark(kind, scheme));
  const [base, ink1, ink2] = inkTones(mark, scheme, a.inkStep);
  const [L, C, H] = toOklch(ink2), shift = a.shift ?? look.tabSide * .95;
  const lift = a.accentLift ?? (scheme === 'dark' ? -.04 : .02);
  const accent = fromOklch([L + lift, Math.max(C, a.accentChroma), H + shift]);
  const line = scheme === 'dark' ? mix(base, [10, 9, 14], a.lineMix ?? .82) : mix(base, [20, 18, 26], a.lineMix ?? .7);
  return { base, ink1, ink2, accent, line, shadow: [0, 0, 0], mark };
}
