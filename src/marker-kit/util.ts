// Shared maths and 3x5 glyph font for the marker kit.
import type { Rgb } from './base';
export type { Rgb };

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const mod = (t: number, p: number) => ((t % p) + p) % p;
export const backOut = (x: number, s = 1.70158) => { x = clamp01(x); const c = x - 1; return 1 + (s + 1) * c * c * c + s * c * c; };
export const expoOut = (x: number) => x >= 1 ? 1 : 1 - 2 ** (-10 * clamp01(x));
export const quintIO = (x: number) => { x = clamp01(x); return x < .5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2; };
export const easeOut3 = (x: number) => 1 - (1 - clamp01(x)) ** 3;
export const easeOut4 = (x: number) => 1 - (1 - clamp01(x)) ** 4;
export const io = (x: number) => { x = clamp01(x); return x < .5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2; };
export const spring = (t: number, f: number, k: number) => t < 0 ? 0 : Math.exp(-k * t) * Math.cos(2 * Math.PI * f * t);
export const easeOut5 = (x: number) => 1 - (1 - clamp01(x)) ** 5;
export const easeLinear = (x: number) => clamp01(x);

/** Named easings the motion layer can pick from. */
export const eases = { outCubic: easeOut3, outQuart: easeOut4, outQuint: easeOut5, outExpo: expoOut, inOutCubic: io, linear: easeLinear } as const;
export type EaseName = keyof typeof eases;

export const hash = (a: number, b: number, c = 0) => {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const rgbCss = (c: Rgb, a = 1) => `rgb(${c[0]} ${c[1]} ${c[2]} / ${a})`;
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** A 3×5 bitmap font for the ASCII layers (device-pixel glyphs; drawn, not typeset). */
export const F35: Record<string, string> = {
  ' ': '000000000000000', '.': '000000000000010', ':': '000010000010000', "'": '010010000000000', '-': '000000111000000', '=': '000111000111000',
  '+': '000010111010000', '*': '000101010101000', 'o': '000111101111000', '%': '101001010100101', '#': '101111101111101', '@': '111101111100111',
  '&': '010101010101011', '$': '011110010011110', '/': '001001010100100', '\\': '100100010001001', '|': '010010010010010', '0': '111101101101111',
  '1': '010110010010111', '?': '111001010000010', '<': '001010100010001', '>': '100010001010100', '^': '010101000000000', '~': '000011110000000',
};
const inkCount = (ch: string) => [...F35[ch]].filter(b => b === '1').length;
/** Density ramp, emptiest to fullest, by inked pixels. */
export const ramp = Object.keys(F35).filter(c => !'/\\|<>^~?01$&'.includes(c)).sort((a, b) => inkCount(a) - inkCount(b));
export const noisy = '#%@&$01?<>/\\'.split('');
export const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export const graphemes = (s: string) => [...segmenter.segment(s)].map(x => x.segment);
