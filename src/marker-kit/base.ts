// Pure colour, seed, and symbol helpers for the Marker Kit runtime (no DOM required).
// Reuses seedFrom, mulberry32 and coverFamilies from the app's procedural-cover.ts.
import { coverFamilies, mulberry32, seedFrom, type CoverFamily, type DitherMethod } from '../procedural-cover';

export type Rgb = [number, number, number];
export type Scheme = 'light' | 'dark';
export type State = 'idle' | 'listening' | 'acting' | 'arriving';

// ---- colour (OKLCH with chroma gamut-fit + WCAG 2 contrast) ---------------------------------------------------------------------------
const lin = (c: number) => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
const delin = (c: number) => c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055;
const lum = ([r, g, b]: Rgb) => .2126 * lin(r / 255) + .7152 * lin(g / 255) + .0722 * lin(b / 255);
export const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
export const hexToRgb = (hex: string): Rgb => { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
export const rgbToHex = (c: Rgb) => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export function toOklch([r8, g8, b8]: Rgb): Rgb {
  const [r, g, b] = [r8, g8, b8].map(c => lin(c / 255));
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const A = 1.9779984951 * l - 2.4285922050 * m + .4505937099 * s;
  const B = .0259040371 * l + .7827717662 * m - .8086757660 * s;
  return [.2104542553 * l + .7936177850 * m - .0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}

function linearFromOklch([L, C, H]: Rgb): Rgb {
  const a = C * Math.cos(H), b = C * Math.sin(H);
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3;
  const m = (L - .1055613458 * a - .0638541728 * b) ** 3;
  const s = (L - .0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
    -.0041960863 * l - .7034186147 * m + 1.7076147010 * s,
  ];
}

export function fromOklch([L, C, H]: Rgb): Rgb {
  const lightness = Math.max(0, Math.min(1, L));
  const fits = (chroma: number) => linearFromOklch([lightness, chroma, H]).every(c => c >= -1e-4 && c <= 1 + 1e-4);
  let low = 0, high = C;
  if (!fits(C)) {
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (fits(mid)) low = mid; else high = mid;
    }
  } else {
    low = C;
  }
  return linearFromOklch([lightness, low, H]).map(c => Math.round(delin(Math.max(0, Math.min(1, c))) * 255)) as Rgb;
}

export function reach(color: Rgb, background: Rgb, target: number, step: number): Rgb {
  const [L, C, H] = toOklch(color);
  let next = color;
  for (let l = L; contrast(next, background) < target && l >= 0 && l <= 1; l += step) next = fromOklch([l, C, H]);
  return next;
}

/** Worst rail/card backgrounds across the seven families (Peony light rail wash, Birch dark hover card). */
export const lightWorst: Rgb = [0xe2, 0xd0, 0xd9];
export const darkWorst: Rgb = [0x2d, 0x2a, 0x24];

/** One user hex colour -> light and dark marks, each >= 3.06:1 against the worst light surface (guaranteeing >= 4.50:1 white symbol contrast); dark stays quiet at night. */
export function markPair(hex: string): { light: Rgb; dark: Rgb } {
  const base = hexToRgb(hex), [L, C, H] = toOklch(base);
  const light = reach(base, lightWorst, 3.06, -.005);
  const dark = reach(fromOklch([Math.max(L, .74), Math.min(C, .15), H]), darkWorst, 3, .01);
  return { light, dark };
}

/** Default mark pairs per agent kind (all light marks >= 4.50:1 vs white symbol except owner-approved omp at 4.44:1). */
export const defaultMarks: Record<string, { light: Rgb; dark: Rgb }> = {
  omp: { light: hexToRgb('#17876f'), dark: hexToRgb('#62d3b6') },
  claude: { light: hexToRgb('#4e62cc'), dark: hexToRgb('#a3b0ff') },
  codex: { light: hexToRgb('#b55f00'), dark: hexToRgb('#e39842') },
  cursor: markPair('#5f8a3a'),
  other: markPair('#c2456b'),
  unknown: markPair('#6a6c74'),
  gemini: { light: hexToRgb('#a552b7'), dark: hexToRgb('#d489e5') },
  copilot: { light: hexToRgb('#806ca6'), dark: hexToRgb('#b39edc') },
  amp: { light: hexToRgb('#cb4a2a'), dark: hexToRgb('#fa8467') },
  aider: { light: hexToRgb('#867700'), dark: hexToRgb('#bcac49') },
  opencode: { light: hexToRgb('#7f7654'), dark: hexToRgb('#b4ab87') },
  cline: { light: hexToRgb('#9d648a'), dark: hexToRgb('#d195bc') },
  windsurf: { light: hexToRgb('#0080a9'), dark: hexToRgb('#50b8e5') },
  droid: { light: hexToRgb('#a8635e'), dark: hexToRgb('#de948e') },
  goose: { light: hexToRgb('#8460d2'), dark: hexToRgb('#b396ff') },
};

/** Glyph colour: white or #14120f, whichever has the best minimum contrast across `palette`, nudged if below `min`. */
export function glyphColour(palette: Rgb[], min = 3): { colour: Rgb; ratio: number } {
  const candidates: Rgb[] = [[255, 255, 255], [0x14, 0x12, 0x0f]];
  let best = candidates[0], bestRatio = 0;
  for (const c of candidates) {
    const r = Math.min(...palette.map(p => contrast(c, p)));
    if (r > bestRatio) { bestRatio = r; best = c; }
  }
  if (bestRatio < min) {
    best = reach(best, palette[0], min, best[0] > 128 ? .01 : -.01);
    bestRatio = Math.min(...palette.map(p => contrast(best, p)));
  }
  return { colour: best, ratio: bestRatio };
}

// ---- symbols (print and proofreading marks; 1-2 graphemes) ----------------------------------------------------------------------------
export const defaultSymbols: Record<string, string> = {
  omp: 'π',
  claude: '¶',
  codex: '§',
  cursor: '†',
  other: '',
  unknown: '∴',
  gemini: '//',
  copilot: '‸',
  amp: '&',
  aider: '±',
  opencode: '[',
  cline: '✓',
  windsurf: '≈',
  droid: '#',
  goose: 'ſ',
};
export const symbolFont = (px: number) => `700 ${px}px "SF Pro Display", "Helvetica Neue", "Apple Symbols", "Hiragino Sans", system-ui, sans-serif`;

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const segment = (s: string): string[] => [...segmenter.segment(s)].map(x => x.segment);

export function normaliseSymbol(s: string): string {
  return segment(s.replace(/[\s\p{C}]/gu, '')).slice(0, 2).join('');
}

export function symbolFor(kind: string, name = '', user?: string): string {
  const clean = normaliseSymbol(user ?? '');
  if (clean) return clean;
  if (kind === 'other' || kind.startsWith('other:')) {
    const n = (name || kind.slice(6)).trim();
    const first = segment(n)[0];
    return first ? first.toUpperCase() : '∴';
  }
  return defaultSymbols[kind] ?? '∴';
}

// ---- deterministic look & seal look ---------------------------------------------------------------------------------------------------
export interface Look {
  kind: string;
  seed: number;
  family: CoverFamily;
  method: Exclude<DitherMethod, 'atkinson'>;
  ink: number;
  tones: 2 | 3;
  tempo: number;
  phase: number;
  tabSide: 1 | -1;
  tabOffset: number;
  crawl: [number, number];
}

export interface SealLook extends Look {
  lobes: number;
  lobeAngle: number[];
  lobeWidth: number[];
  lobeAmp: number[];
  lobeRate: number[];
  lobePhase: number[];
  grad: number;
}

export const seedSalt = 'hmb-agent/3';
const methods = ['bayer4', 'bayer8', 'blue'] as const;
const crawls: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1], [-1, 0], [0, -1]];

export const kindSlots: Record<string, { family: CoverFamily; method: typeof methods[number] }> = {
  omp: { family: 'stripes', method: 'blue' },
  claude: { family: 'flow', method: 'bayer8' },
  codex: { family: 'contours', method: 'bayer4' },
  cursor: { family: 'stripes', method: 'bayer8' },
  other: { family: 'truchet', method: 'bayer8' },
  unknown: { family: 'arcs', method: 'bayer4' },
  gemini: { family: 'flow', method: 'blue' },
  copilot: { family: 'arcs', method: 'blue' },
  amp: { family: 'contours', method: 'bayer4' },
  aider: { family: 'stripes', method: 'bayer4' },
  opencode: { family: 'truchet', method: 'blue' },
  cline: { family: 'flow', method: 'blue' },
  windsurf: { family: 'arcs', method: 'bayer8' },
  droid: { family: 'contours', method: 'bayer8' },
  goose: { family: 'truchet', method: 'bayer4' },
};

export function lookFor(kind: string, terminal = '', pid = 0): Look {
  const kindSeed = seedFrom(`${seedSalt}\n${kind}`);
  const seed = terminal ? seedFrom(`${seedSalt}\n${kind}\n${terminal}`) : kindSeed;
  const k = mulberry32(kindSeed);
  const i = mulberry32(seedFrom(`${seedSalt}\n${kind}\n${terminal}\n${pid}`));
  const drawnMethod = methods[Math.floor(k() * methods.length)];
  const slot = kindSlots[kind];
  const family = slot?.family ?? coverFamilies[(kindSeed >>> 24) % coverFamilies.length];
  const method = slot?.method ?? drawnMethod;
  const ink = .2 + .1 * k();
  const tones: 2 | 3 = k() < .5 ? 2 : 3;
  const tempo = .9 + .22 * k();
  const tabSide: 1 | -1 = k() < .5 ? -1 : 1;
  const tabOffset = .14 + .08 * k();
  const crawl = crawls[Math.floor(k() * crawls.length)];
  return { kind, seed, family, method, ink, tones, tempo, phase: i(), tabSide, tabOffset, crawl };
}

const lobeSlots: Record<string, number> = { omp: 2, claude: 3, codex: 3, cursor: 2, other: 3, unknown: 3 };

export function sealLookFor(kind: string, terminal = '', pid = 0): SealLook {
  const look = lookFor(kind, terminal, pid);
  const k = mulberry32(seedFrom(`hmb-agent/seal-1\n${kind}\n${terminal}`));
  const lobes = lobeSlots[kind] ?? 2 + Math.floor(k() * 2);
  const start = k() * Math.PI * 2;
  const lobeAngle: number[] = [], lobeWidth: number[] = [], lobeAmp: number[] = [], lobeRate: number[] = [], lobePhase: number[] = [];
  for (let i = 0; i < lobes; i++) {
    lobeAngle.push(start + (i + (k() - .5) * .5) * Math.PI * 2 / lobes);
    lobeWidth.push(.9 + .5 * k());
    lobeAmp.push(.65 + .35 * k());
    lobeRate.push(k() < .5 ? 1 : 2);
    lobePhase.push(k() * Math.PI * 2);
  }
  const grad = -Math.PI / 2 + (k() - .5) * .9;
  return { ...look, lobes, lobeAngle, lobeWidth, lobeAmp, lobeRate, lobePhase, grad };
}
