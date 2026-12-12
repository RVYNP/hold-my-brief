import './agent-appearance.css';
import { onAppearanceChange, scheme as themeScheme } from './theme';
import {
  Marker,
  defaultMarks,
  defaultRecipeFor,
  defaultRecipes,
  defaultsFor,
  markFromHex,
  markPair,
  normaliseSymbol,
  resolveAttrs,
  resolveMotion,
  rgbToHex,
  symbolFor,
  validate,
  type MotionAttrs,
  type PaletteAttrs,
  type Recipe,
  type Rgb,
  type Scheme,
} from './marker-kit';

/**
 * How an agent looks wherever the reader draws one: CSS tokens in agent-appearance.css (carried by `--a` on every element with `data-agent`)
 * and `agentIcon`, the procedural Marker Kit Canvas 2D renderer driven by bundled Round 17 recipes or user-assigned `v: 1` JSON recipes.
 */

/** The kinds `hmb` recognises (docs/agent-control.md), in the order Settings lists them. Any other kind uses `other`'s colour family. */
export const knownKinds = [
  'omp', 'claude', 'codex', 'cursor',
  'gemini', 'copilot', 'amp', 'aider', 'opencode', 'cline', 'windsurf', 'droid', 'goose',
  'other',
] as const;
export type KnownKind = typeof knownKinds[number];
export const kindLabels: Record<KnownKind, string> = {
  omp: 'omp',
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  gemini: 'Gemini CLI',
  copilot: 'Copilot',
  amp: 'Amp',
  aider: 'Aider',
  opencode: 'OpenCode',
  cline: 'Cline',
  windsurf: 'Windsurf',
  droid: 'Droid',
  goose: 'Goose',
  other: 'Other agents',
};
/** The colour family of a kind: itself when known, `other` for anything else. */
export const toneOf = (kind: string): KnownKind => (knownKinds as readonly string[]).includes(kind) ? kind as KnownKind : 'other';

/** The four states of an icon: `idle` and `listening` loop; `acting` and `arriving` play once and settle (see `settlesTo`). */
export const iconStates = ['idle', 'listening', 'acting', 'arriving'] as const;
export type IconState = typeof iconStates[number];
export type IconSize = 18 | 20 | 30 | 34;
export const looping: Readonly<Record<IconState, boolean>> = { idle: true, listening: true, acting: false, arriving: false };
/** Where a state goes when it has played to its end: the loops stay, `acting` returns to `listening` and `arriving` to `idle`. */
export const settlesTo: Readonly<Record<IconState, IconState>> = { idle: 'idle', listening: 'listening', acting: 'listening', arriving: 'idle' };

/** The most a recipe file may weigh (also enforced by the native side, which writes it). */
export const ICON_MAX_BYTES = 512 * 1024;
/** The squircle of the canvas mocks, 24 units wide (kept exported for downstream surfaces). */
export const squirclePath = 'M12 0C20.4 0 24 3.6 24 12S20.4 24 12 24S0 20.4 0 12S3.6 0 12 0Z';

// ------------------------------------------------------------------ recipe validation & art registry

export type IconCheck = { ok: true; recipe: Recipe; data: Record<string, unknown> } | { ok: false; reasons: string[] };

/**
 * Checks the text of a Marker Kit JSON recipe file (`v: 1`):
 * at most 512 KB, valid JSON object, schema-validated via `marker-kit/recipe.ts` `validate()`.
 * A refusal carries clear user-facing reasons.
 */
export function validateIconFile(text: string): IconCheck {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > ICON_MAX_BYTES) return { ok: false, reasons: [`The file is ${Math.ceil(bytes / 1024)} KB; an icon recipe may be at most ${ICON_MAX_BYTES / 1024} KB.`] };
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { ok: false, reasons: ['The file is not valid JSON.'] }; }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, reasons: ['The file is not a Marker Kit recipe (expected a JSON object with v: 1 and layers).'] };
  }
  const checked = validate(data);
  if (!checked.ok) {
    const reasons = checked.issues.map(issue => issue.path ? `${issue.path}: ${issue.message}.` : `${issue.message}.`);
    return { ok: false, reasons };
  }
  return { ok: true, recipe: checked.recipe, data: data as Record<string, unknown> };
}

const assigned = new Map<string, Recipe>();
const artListeners = new Set<() => void>();
const notifyArt = () => { for (const listener of artListeners) listener(); };

/** Sets the recipe the user assigned to `kind` (Marker Kit `v: 1` JSON text), or clears it with `null`. */
export function assignArt(kind: string, text: string | null): IconCheck | undefined {
  if (text === null) {
    if (assigned.delete(kind)) notifyArt();
    return undefined;
  }
  const check = validateIconFile(text);
  if (check.ok) assigned.set(kind, check.recipe); else assigned.delete(kind);
  notifyArt();
  return check;
}

/** Replaces every assignment with `texts` (kind to recipe JSON text), as the native side lists them at start-up. */
export function loadAssignedArt(texts: Readonly<Record<string, string>>) {
  assigned.clear();
  for (const [kind, text] of Object.entries(texts)) {
    const check = validateIconFile(text);
    if (check.ok) assigned.set(kind, check.recipe);
  }
  notifyArt();
}

/** The active recipe for `kind`: user-assigned recipe if any, else the bundled Round 17 default recipe. */
export const artFor = (kind: string): Recipe => assigned.get(kind) ?? defaultRecipeFor(kind);
/** Whether the user assigned a custom recipe file to `kind`. */
export const hasAssignedArt = (kind: string) => assigned.has(kind);
/** Whether the app bundles a built-in recipe for `kind`. */
export const hasBundledArt = (kind: string) => kind in defaultRecipes;

// ------------------------------------------------------------------ user preferences (effects, colour, symbol)

export const agentLooksKey = 'hold-my-brief:agent-looks';
export type AgentLooks = { effects: boolean; colours: Record<string, string>; symbols: Record<string, string> };
export const defaultAgentLooks: AgentLooks = { effects: true, colours: {}, symbols: {} };

const hexColor = /^#[0-9a-f]{6}$/i;
const MAX_LOOK_ENTRIES = 32;

export function parseAgentLooks(raw: string | null): AgentLooks {
  try {
    const saved = JSON.parse(raw ?? 'null') as Partial<AgentLooks> | null;
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return { effects: true, colours: {}, symbols: {} };
    const effects = typeof saved.effects === 'boolean' ? saved.effects : true;
    const colours: Record<string, string> = {};
    if (saved.colours && typeof saved.colours === 'object' && !Array.isArray(saved.colours)) {
      const entries = Object.entries(saved.colours).filter(([k, v]) => k.trim().length > 0 && typeof v === 'string' && hexColor.test(v));
      for (const [k, v] of entries.slice(-MAX_LOOK_ENTRIES)) colours[k] = v.toLowerCase();
    }
    const symbols: Record<string, string> = {};
    if (saved.symbols && typeof saved.symbols === 'object' && !Array.isArray(saved.symbols)) {
      const entries = Object.entries(saved.symbols)
        .map(([k, v]) => [k, typeof v === 'string' ? normaliseSymbol(v) : ''] as const)
        .filter(([k, v]) => k.trim().length > 0 && v.length > 0);
      for (const [k, v] of entries.slice(-MAX_LOOK_ENTRIES)) symbols[k] = v;
    }
    return { effects, colours, symbols };
  } catch {
    return { effects: true, colours: {}, symbols: {} };
  }
}

let looks: AgentLooks = loadStoredLooks();
const lookListeners = new Set<(next: AgentLooks) => void>();

function loadStoredLooks(): AgentLooks {
  try {
    if (typeof localStorage !== 'undefined') return parseAgentLooks(localStorage.getItem(agentLooksKey));
  } catch { /* Storage may be unavailable. */ }
  return { effects: true, colours: {}, symbols: {} };
}

function syncCssAgentTokens(next: AgentLooks) {
  if (typeof document === 'undefined') return;
  const style = document.documentElement.style;
  for (const kind of knownKinds) {
    const hex = next.colours[kind];
    if (hex) {
      const pair = markPair(hex);
      style.setProperty(`--agent-${kind}`, `light-dark(${rgbToHex(pair.light)}, ${rgbToHex(pair.dark)})`);
    } else {
      style.removeProperty(`--agent-${kind}`);
    }
  }
}

function commitLooks(next: AgentLooks) {
  looks = next;
  syncCssAgentTokens(next);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(agentLooksKey, JSON.stringify(next));
  } catch { /* Optional preference. */ }
  for (const listener of lookListeners) listener(next);
}

export const agentLooks = (): AgentLooks => looks;
export function setAgentEffects(enabled: boolean) {
  if (looks.effects === enabled) return;
  commitLooks({ ...looks, effects: enabled });
}
export function setAgentColour(kind: string, hex: string | null) {
  const colours = { ...looks.colours };
  if (hex === null || !hexColor.test(hex)) delete colours[kind];
  else {
    delete colours[kind];
    colours[kind] = hex.toLowerCase();
    const keys = Object.keys(colours);
    while (keys.length > MAX_LOOK_ENTRIES) delete colours[keys.shift()!];
  }
  commitLooks({ ...looks, colours });
}
export function setAgentSymbol(kind: string, symbol: string | null) {
  const symbols = { ...looks.symbols };
  const clean = symbol ? normaliseSymbol(symbol) : '';
  if (!clean) delete symbols[kind];
  else {
    delete symbols[kind];
    symbols[kind] = clean;
    const keys = Object.keys(symbols);
    while (keys.length > MAX_LOOK_ENTRIES) delete symbols[keys.shift()!];
  }
  commitLooks({ ...looks, symbols });
}
export function resetAgentOverrides(kind: string) {
  const colours = { ...looks.colours };
  const symbols = { ...looks.symbols };
  const changed = (kind in colours) || (kind in symbols);
  delete colours[kind];
  delete symbols[kind];
  if (changed) commitLooks({ ...looks, colours, symbols });
}
export function hasAgentOverrides(kind: string): boolean {
  return hasAssignedArt(kind) || kind in looks.colours || kind in looks.symbols;
}
export function onAgentLooksChange(listener: (next: AgentLooks) => void): () => void {
  lookListeners.add(listener);
  return () => { lookListeners.delete(listener); };
}

/** Default colour hex for a kind in `scheme`, used to seed the Settings colour picker. */
export function defaultColourHex(kind: string, scheme: Scheme = currentScheme()): string {
  const recipe = artFor(kind);
  const palLayer = recipe.layers.find(l => l.type === 'palette' && l.visible !== false);
  const palAttrs = palLayer ? resolveAttrs<PaletteAttrs>(palLayer) : (defaultsFor('palette') as unknown as PaletteAttrs);
  if (palAttrs.mark) return rgbToHex(markFromHex(palAttrs.mark, scheme));
  const entry = defaultMarks[kind] ?? defaultMarks[kind.split(':')[0]] ?? defaultMarks.other;
  return rgbToHex(entry[scheme]);
}

/** Default symbol for `kind` (and optional `name` for `other` agents). */
export function defaultSymbolFor(kind: string, name = ''): string {
  const custom = assigned.get(kind);
  if (custom?.symbol) return normaliseSymbol(custom.symbol) || symbolFor(kind, name);
  return symbolFor(kind, name);
}

// ------------------------------------------------------------------ environment helpers & shared rAF clock

function currentScheme(): Scheme {
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme) return themeScheme();
  if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  return 'light';
}

function isReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isForcedColors(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(forced-colors: active)').matches;
}

function currentDpr(): number {
  const raw = typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(3, Math.max(1, Math.round(raw * 2) / 2));
}

function durationsOf(recipe: Recipe): Record<IconState, number> {
  const ml = recipe.layers.find(l => l.type === 'motion' && l.visible !== false);
  const ma = ml ? resolveAttrs<MotionAttrs>(ml) : (defaultsFor('motion') as unknown as MotionAttrs);
  return resolveMotion(ma).dur;
}

const stepMsFor: Readonly<Record<IconState, number>> = {
  idle: 1000 / 15,
  listening: 1000 / 20,
  acting: 1000 / 30,
  arriving: 1000 / 30,
};

interface ClockClient {
  readonly state: IconState;
  readonly startedAt: number;
  lastStepAt: number;
  tick(nowMs: number, windowInactive: boolean): void;
}

const clockClients = new Set<ClockClient>();
let rafId: number | null = null;
let visibilityWired = false;

function onVisibilityChange() {
  if (typeof document === 'undefined') return;
  if (document.hidden) {
    stopClock();
  } else if (clockClients.size > 0) {
    const now = performance.now();
    for (const client of clockClients) client.lastStepAt = now - 1000;
    startClock();
  }
}

function ensureVisibilityListener() {
  if (visibilityWired || typeof document === 'undefined') return;
  document.addEventListener('visibilitychange', onVisibilityChange);
  visibilityWired = true;
}

function stopClock() {
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
  }
  rafId = null;
}

function clockFrame(nowMs: number) {
  rafId = null;
  if (clockClients.size === 0 || (typeof document !== 'undefined' && document.hidden)) return;
  const inactive = typeof document !== 'undefined' && document.documentElement.classList.contains('window-inactive');
  for (const client of [...clockClients]) {
    if (!clockClients.has(client)) continue;
    const step = stepMsFor[client.state];
    if (nowMs - client.lastStepAt >= step - 1) {
      client.lastStepAt = nowMs;
      client.tick(nowMs, inactive);
    }
  }
  if (clockClients.size > 0 && !(typeof document !== 'undefined' && document.hidden)) {
    rafId = requestAnimationFrame(clockFrame);
  }
}

function startClock() {
  ensureVisibilityListener();
  if (rafId !== null || clockClients.size === 0) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (typeof requestAnimationFrame !== 'function') return;
  rafId = requestAnimationFrame(clockFrame);
}

function registerClock(client: ClockClient) {
  clockClients.add(client);
  startClock();
}

function unregisterClock(client: ClockClient) {
  clockClients.delete(client);
  if (clockClients.size === 0) stopClock();
}

/** Number of mounted icons currently driven by the shared rAF clock (0 when paused, reduced at rest, or effects off). */
export const activeClockCount = (): number => clockClients.size;

// Apply any stored custom colour CSS tokens on module load.
syncCssAgentTokens(looks);

// ------------------------------------------------------------------ the component

export type AgentIconElement = HTMLSpanElement & { setState(state: IconState): void; destroy(): void };

export interface AgentIconInput {
  kind: string;
  name: string;
  terminal?: string;
  pid?: number;
  siblingIndex?: number;
}

export interface AgentIconOptions {
  size: IconSize;
  state?: IconState;
  ribbon?: number;
  carryDir?: number;
}

/**
 * The procedural icon of an agent: an element `size` px wide in `state`.
 * Renders the Marker Kit recipe (default Round 17 recipe for `agent.kind` or user-assigned custom JSON recipe) onto a Canvas 2D surface
 * with per-agent colour and symbol overrides, global Effects toggle, Reduce Motion support, and a shared single rAF clock.
 */
export function agentIcon(agent: AgentIconInput, { size, state = 'idle', ribbon, carryDir }: AgentIconOptions): AgentIconElement {
  const element = document.createElement('span') as AgentIconElement;
  element.className = 'agent-icon';
  element.dataset.agent = toneOf(agent.kind);
  element.dataset.state = state;
  element.dataset.art = 'procedural';
  element.style.setProperty('--size', `${size}px`);
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', agent.name);

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  element.append(canvas);

  let currentState: IconState = state;
  let startedAt = performance.now();
  let destroyed = false;
  let marker: Marker | null = null;
  let durations: Record<IconState, number> = durationsOf(artFor(agent.kind));
  let settleTimer: ReturnType<typeof setTimeout> | null = null;

  const ctx = (() => {
    try { return canvas.getContext('2d'); } catch { return null; }
  })();

  const clearSettleTimer = () => {
    if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null; }
  };

  const resolveSymbolOverride = (): string | undefined => {
    const userSym = looks.symbols[agent.kind];
    if (userSym) return userSym;
    if (!hasAssignedArt(agent.kind) && toneOf(agent.kind) === 'other' && agent.kind !== 'unknown') {
      return symbolFor('other', agent.name);
    }
    return undefined;
  };

  const resolveMarkOverride = (scheme: Scheme): Rgb | undefined => {
    const hex = looks.colours[agent.kind];
    return hex ? markFromHex(hex, scheme) : undefined;
  };

  const effectiveEffects = () => looks.effects && !isForcedColors();

  const paintAt = (tSec: number) => {
    if (!marker || !ctx) return;
    marker.paint(ctx, currentState, tSec);
  };

  const client: ClockClient = {
    get state() { return currentState; },
    get startedAt() { return startedAt; },
    lastStepAt: 0,
    tick(nowMs, windowInactive) {
      if (destroyed) return;
      if (windowInactive && looping[currentState]) return;
      const elapsed = Math.max(0, (nowMs - startedAt) / 1000);
      if (!looping[currentState] && elapsed >= durations[currentState]) {
        currentState = settlesTo[currentState];
        element.dataset.state = currentState;
        startedAt = nowMs;
        paintAt(0);
        syncScheduling();
        return;
      }
      paintAt(elapsed);
    },
  };

  const syncScheduling = () => {
    unregisterClock(client);
    clearSettleTimer();
    if (destroyed) return;
    const fx = effectiveEffects();
    const reduced = isReducedMotion();
    if (!fx) return; // Effects off: static flat face + symbol, zero timers.
    if (reduced) {
      // Reduce Motion: static held frames; one-shots settle after their duration without running rAF.
      if (!looping[currentState]) {
        const ms = Math.max(16, Math.round(durations[currentState] * 1000));
        settleTimer = setTimeout(() => {
          settleTimer = null;
          if (destroyed) return;
          currentState = settlesTo[currentState];
          element.dataset.state = currentState;
          startedAt = performance.now();
          paintAt(0);
        }, ms);
      }
      return;
    }
    client.lastStepAt = performance.now();
    registerClock(client);
  };

  const rebuild = () => {
    if (destroyed) return;
    const recipe = artFor(agent.kind);
    const scheme = currentScheme();
    const fx = effectiveEffects();
    const reduced = isReducedMotion();
    const dpr = currentDpr();
    element.dataset.effects = fx ? 'on' : 'off';
    element.dataset.custom = hasAssignedArt(agent.kind) ? 'true' : 'false';
    durations = durationsOf(recipe);

    if (ctx) {
      try {
        marker = new Marker(recipe, {
          size,
          dpr,
          scheme,
          effects: fx,
          reduced,
          ribbon,
          carryDir,
          symbol: resolveSymbolOverride(),
          mark: resolveMarkOverride(scheme),
          siblingIndex: agent.siblingIndex,
          terminal: agent.terminal,
          pid: agent.pid,
        });
        durations = marker.durations;
        canvas.width = marker.W;
        canvas.height = marker.H;
        canvas.style.width = `${marker.cssW}px`;
        canvas.style.height = `${marker.cssH}px`;
        canvas.style.left = `${-marker.pad}px`;
        canvas.style.top = `${-marker.pad}px`;
      } catch {
        marker = null;
      }
    }
    paintAt(0);
    syncScheduling();
  };

  // Subscribe to global theme, looks, assigned art, and media query changes.
  const unsubAppearance = onAppearanceChange(() => rebuild());
  const unsubLooks = onAgentLooksChange(() => rebuild());
  const onArtChange = () => rebuild();
  artListeners.add(onArtChange);

  const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined;
  const schemeQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;
  const onMediaChange = () => rebuild();
  reducedQuery?.addEventListener('change', onMediaChange);
  schemeQuery?.addEventListener('change', onMediaChange);

  rebuild();

  element.setState = (next: IconState) => {
    if (destroyed) return;
    currentState = next;
    element.dataset.state = next;
    startedAt = performance.now();
    paintAt(0);
    syncScheduling();
  };

  element.destroy = () => {
    if (destroyed) return;
    destroyed = true;
    unregisterClock(client);
    clearSettleTimer();
    unsubAppearance();
    unsubLooks();
    artListeners.delete(onArtChange);
    reducedQuery?.removeEventListener('change', onMediaChange);
    schemeQuery?.removeEventListener('change', onMediaChange);
    marker = null;
  };

  return element;
}
