// Recipe model: JSON in, validated and defaulted. A recipe is `{ v, name, kind, symbol?, seed?, layers[] }`; layers draw bottom to top.
import { attrDef, layerDefs, layerTypes, type AttrDef, type AttrValue, type LayerType } from './schema';

export interface Layer { id: string; type: LayerType; name?: string; visible?: boolean; attrs?: Record<string, AttrValue> }
/** Any seeded value a recipe can pin; omitted = the kind's seed (`hmb-agent/rosette-1`, `hmb-agent/seal-1`). */
export interface SeedOverrides { fold?: number; fold2?: number; phase?: number; grad?: number; tabSide?: 1 | -1; tempo?: number; loopPhase?: number; method?: 'blue' | 'bayer4' | 'bayer8' }
export interface Recipe { v: 1; name: string; kind: string; symbol?: string | null; seed?: SeedOverrides; layers: Layer[] }

export const defaultsFor = (type: LayerType): Record<string, AttrValue> => Object.fromEntries(layerDefs[type].attrs.map(a => [a.key, a.default]));
/** All attributes of a layer with defaults filled in (does not clamp: see `validate`). */
export const resolveAttrs = <T>(l: Layer): T => ({ ...defaultsFor(l.type), ...(l.attrs ?? {}) }) as unknown as T;

let counter = 0;
export const newId = (type: string) => `${type}-${Date.now().toString(36)}${(counter++).toString(36)}`;
export const newLayer = (type: LayerType, attrs: Record<string, AttrValue> = {}): Layer => ({ id: newId(type), type, attrs });
export const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

export function layerOf(r: Recipe, type: LayerType): Layer | undefined { return r.layers.find(l => l.type === type && l.visible !== false); }
export function layersOf(r: Recipe, type: LayerType): Layer[] { return r.layers.filter(l => l.type === type && l.visible !== false); }

export interface Issue { path: string; message: string }

function checkAttr(def: AttrDef, v: unknown, path: string, out: Issue[]): AttrValue | undefined {
  if (v === null) { if (!def.auto) out.push({ path, message: 'null is only allowed for auto attributes' }); return null; }
  switch (def.type) {
    case 'number': case 'int': {
      if (typeof v !== 'number' || !Number.isFinite(v)) { out.push({ path, message: 'expected a number' }); return undefined; }
      if (def.type === 'int' && !Number.isInteger(v)) out.push({ path, message: 'expected an integer' });
      if (v < def.min! - 1e-9 || v > def.max! + 1e-9) out.push({ path, message: `${v} outside ${def.min}..${def.max}` });
      return v;
    }
    case 'bool': if (typeof v !== 'boolean') { out.push({ path, message: 'expected a boolean' }); return undefined; } return v;
    case 'enum': if (typeof v !== 'string' || !def.options!.some(o => o.value === v)) { out.push({ path, message: `expected one of ${def.options!.map(o => o.value).join(', ')}` }); return undefined; } return v;
    case 'color': if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) { out.push({ path, message: 'expected #rrggbb' }); return undefined; } return v;
    case 'text': if (typeof v !== 'string') { out.push({ path, message: 'expected a string' }); return undefined; } return v;
  }
}

/** Validate a recipe from untrusted JSON. Returns the normalised recipe (unknown attributes dropped, out-of-range values clamped) and every issue found. */
export function validate(input: unknown): { ok: boolean; issues: Issue[]; recipe: Recipe } {
  const issues: Issue[] = [], j = (input ?? {}) as Partial<Recipe>;
  if (typeof input !== 'object' || input === null || Array.isArray(input)) issues.push({ path: '', message: 'recipe must be an object' });
  if (j.v !== 1) issues.push({ path: 'v', message: 'expected v: 1' });
  const recipe: Recipe = { v: 1, name: typeof j.name === 'string' ? j.name : 'untitled', kind: typeof j.kind === 'string' && j.kind ? j.kind : 'omp', symbol: typeof j.symbol === 'string' ? j.symbol : null, layers: [] };
  if (j.seed && typeof j.seed === 'object' && !Array.isArray(j.seed)) {
    const s = j.seed as Record<string, unknown>, keep: Record<string, unknown> = {};
    for (const k of ['fold', 'fold2', 'phase', 'grad', 'tempo', 'loopPhase']) if (s[k] !== undefined) { if (typeof s[k] === 'number' && Number.isFinite(s[k])) keep[k] = s[k]; else issues.push({ path: `seed.${k}`, message: 'expected a number' }); }
    if (s.tabSide !== undefined) { if (s.tabSide === 1 || s.tabSide === -1) keep.tabSide = s.tabSide; else issues.push({ path: 'seed.tabSide', message: 'expected 1 or -1' }); }
    if (s.method !== undefined) { if (['blue', 'bayer4', 'bayer8'].includes(s.method as string)) keep.method = s.method; else issues.push({ path: 'seed.method', message: 'expected blue, bayer4 or bayer8' }); }
    recipe.seed = keep as SeedOverrides;
  } else if (j.seed !== undefined && j.seed !== null) {
    issues.push({ path: 'seed', message: 'expected an object' });
  }
  if (!Array.isArray(j.layers)) issues.push({ path: 'layers', message: 'expected an array' });
  const ids = new Set<string>();
  (Array.isArray(j.layers) ? j.layers as unknown[] : []).forEach((raw, i) => {
    const p = `layers[${i}]`, l = raw as Partial<Layer> & { type: LayerType; attrs?: Record<string, unknown> };
    if (!l || typeof l !== 'object' || !layerTypes.includes(l.type)) { issues.push({ path: `${p}.type`, message: `expected one of ${layerTypes.join(', ')}` }); return; }
    const id = typeof l.id === 'string' && l.id && !ids.has(l.id) ? l.id : newId(l.type); ids.add(id);
    const out: Layer = { id, type: l.type, attrs: {} };
    if (typeof l.name === 'string') out.name = l.name;
    if (l.visible === false) out.visible = false;
    for (const [k, v] of Object.entries(l.attrs ?? {})) {
      const def = attrDef(l.type, k);
      if (!def) { issues.push({ path: `${p}.attrs.${k}`, message: 'unknown attribute' }); continue; }
      const before = issues.length, val = checkAttr(def, v, `${p}.attrs.${k}`, issues);
      if (val === undefined) continue;
      out.attrs![k] = typeof val === 'number' && issues.length > before ? Math.min(def.max!, Math.max(def.min!, val)) : val;
    }
    recipe.layers.push(out);
  });
  for (const t of ['face', 'symbol', 'palette', 'motion', 'card', 'surface'] as const) {
    const n = recipe.layers.filter(l => l.type === t).length;
    if (n > 1) issues.push({ path: 'layers', message: `at most one ${t} layer (found ${n})` });
  }
  if (!recipe.layers.some(l => l.type === 'face')) issues.push({ path: 'layers', message: 'a marker needs a face layer' });
  return { ok: issues.length === 0, issues, recipe };
}

/** A blank marker: palette, motion, card, surface and a face with its symbol. */
export function blankRecipe(name = 'new', kind = 'omp'): Recipe {
  return { v: 1, name, kind, symbol: null, layers: [newLayer('palette'), newLayer('motion'), newLayer('card'), newLayer('surface'), newLayer('face'), newLayer('symbol')] };
}

/** Canonical JSON: stable key order, so equal recipes serialise equally. */
export function stringify(r: Recipe): string {
  const order = (o: unknown): unknown => Array.isArray(o) ? o.map(order) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, order((o as Record<string, unknown>)[k])])) : o;
  const attrs = (l: Layer) => ({ ...l, attrs: Object.fromEntries(Object.entries(l.attrs ?? {}).sort(([a], [b]) => a < b ? -1 : 1)) });
  return JSON.stringify(order({ ...r, layers: r.layers.map(attrs) }), null, 2);
}
