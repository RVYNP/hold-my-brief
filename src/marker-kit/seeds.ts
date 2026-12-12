// Seeds per kind: the rosette stream `hmb-agent/rosette-1\n<kind>` (fold, second fold, phase) and the seal stream
// `hmb-agent/seal-1` (lobes, gradient angle…, via sealLookFor). A recipe's `seed` block pins any of them.
import { mulberry32, seedFrom } from '../procedural-cover';
import { defaultMarks, hexToRgb, markPair, sealLookFor, symbolFor, type Rgb, type Scheme, type SealLook } from './base';
import type { SeedOverrides } from './recipe';

/** Rosette fold per kind (table), else hashed 5-9. */
export const folds: Record<string, number> = {
  omp: 6, claude: 8, codex: 5, cursor: 7, other: 9, unknown: 4,
  gemini: 10, copilot: 3, amp: 12, aider: 9, opencode: 4, cline: 12, windsurf: 11, droid: 10, goose: 6,
};
export const kinds = [
  'omp', 'claude', 'codex', 'cursor', 'other', 'unknown',
  'gemini', 'copilot', 'amp', 'aider', 'opencode', 'cline', 'windsurf', 'droid', 'goose',
] as const;
export const kindNames: Record<string, string> = {
  omp: 'omp', claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', other: 'other', unknown: 'unknown',
  gemini: 'Gemini CLI', copilot: 'Copilot', amp: 'Amp', aider: 'Aider', opencode: 'OpenCode',
  cline: 'Cline', windsurf: 'Windsurf', droid: 'Droid', goose: 'Goose',
};

export interface Seeds { fold: number; fold2: number; phase: number; look: SealLook }

export function resolveSeeds(kind: string, over: SeedOverrides = {}, terminal = '', pid = 0): Seeds {
  const r = mulberry32(seedFrom(`hmb-agent/rosette-1\n${kind}`));
  let fold = folds[kind] ?? 5 + Math.floor(r() * 5);
  let fold2 = fold + 1 + Math.floor(r() * 3);
  let phase = r() * Math.PI * 2;
  const look = sealLookFor(kind, terminal, pid);
  if (over.fold !== undefined) { const keep = fold2 - fold; fold = over.fold; fold2 = over.fold2 ?? fold + keep; } else if (over.fold2 !== undefined) fold2 = over.fold2;
  if (over.phase !== undefined) phase = over.phase;
  if (over.grad !== undefined) look.grad = over.grad;
  if (over.tabSide !== undefined) look.tabSide = over.tabSide;
  if (over.tempo !== undefined) look.tempo = over.tempo;
  if (over.loopPhase !== undefined) look.phase = over.loopPhase;
  if (over.method !== undefined) look.method = over.method;
  return { fold, fold2, phase, look };
}

/** Deterministic sibling offset: shifts rosette by 1 pleat per sibling and alternates tabSide. */
export function resolveSibling(base: Seeds, siblingIndex: number): Seeds {
  if (siblingIndex <= 0) return base;
  const pleatRad = Math.PI / (2 * base.fold);
  return {
    ...base,
    phase: (base.phase + siblingIndex * pleatRad) % (Math.PI * 2),
    look: { ...base.look, tabSide: siblingIndex % 2 === 1 ? (-base.look.tabSide as 1 | -1) : base.look.tabSide },
  };
}

/** The agent's default mark for a scheme (`other:<name>` kinds use `other`). */
export function defaultMark(kind: string, scheme: Scheme): Rgb {
  const m = defaultMarks[kind] ?? defaultMarks[kind.split(':')[0]] ?? defaultMarks.other;
  return m[scheme];
}
export const markFromHex = (hex: string, scheme: Scheme): Rgb => markPair(hex)[scheme];
export { symbolFor, hexToRgb };
