// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ICON_MAX_BYTES,
  activeClockCount,
  agentIcon,
  agentLooks,
  artFor,
  assignArt,
  defaultColourHex,
  defaultSymbolFor,
  hasAssignedArt,
  hasBundledArt,
  iconStates,
  kindLabels,
  knownKinds,
  loadAssignedArt,
  looping,
  parseAgentLooks,
  resetAgentOverrides,
  setAgentColour,
  setAgentEffects,
  setAgentSymbol,
  settlesTo,
  toneOf,
  validateIconFile,
} from '../src/agent-appearance';
import {
  blankRecipe,
  channelsFor,
  contrast,
  defaultMarks,
  defaultRecipes,
  glyphColour,
  markPair,
  normaliseSymbol,
  resolveMotion,
  resolvePalette,
  resolveSeeds,
  resolveSibling,
  rgbToHex,
  stringify,
  validate,
  type Recipe,
} from '../src/marker-kit';
import { lightWorst } from '../src/marker-kit/base';

function recipeJson(change: (r: Record<string, any>) => void = () => undefined): string {
  const base: Record<string, any> = JSON.parse(JSON.stringify(defaultRecipes.omp));
  change(base);
  return JSON.stringify(base);
}

const reasonsOf = (text: string) => {
  const check = validateIconFile(text);
  return check.ok ? [] : check.reasons;
};

describe('Marker Kit recipe validation', () => {
  it('validates all 6 bundled default agent recipes cleanly', () => {
    expect(Object.keys(defaultRecipes).sort()).toEqual(['claude', 'codex', 'cursor', 'omp', 'other', 'unknown']);
    for (const [kind, recipe] of Object.entries(defaultRecipes)) {
      const check = validate(recipe);
      expect(check.ok, `${kind} default recipe failed: ${JSON.stringify(check.issues)}`).toBe(true);
      expect(check.issues).toEqual([]);
      const roundTrip = validateIconFile(stringify(recipe));
      expect(roundTrip.ok).toBe(true);
      expect(hasBundledArt(kind)).toBe(true);
    }
  });

  it('passes valid builder-exported v: 1 recipes and refuses oversized or malformed files', () => {
    const blank = blankRecipe('custom', 'claude');
    expect(validateIconFile(JSON.stringify(blank)).ok).toBe(true);

    const big = recipeJson(r => { r.name = 'x'.repeat(ICON_MAX_BYTES); });
    expect(reasonsOf(big)).toEqual([expect.stringMatching(/^The file is 513 KB; an icon recipe may be at most 512 KB\.$/)]);
    expect(validateIconFile(recipeJson(r => { r.name = 'x'.repeat(ICON_MAX_BYTES - 4096); })).ok).toBe(true);

    expect(reasonsOf('{ nope')).toEqual(['The file is not valid JSON.']);
    expect(reasonsOf('[1, 2]')).toEqual(['The file is not a Marker Kit recipe (expected a JSON object with v: 1 and layers).']);
    expect(reasonsOf(recipeJson(r => { r.v = 2; }))).toEqual(['v: expected v: 1.']);
    expect(reasonsOf(recipeJson(r => { r.layers = r.layers.filter((l: any) => l.type !== 'face'); }))).toContain('layers: a marker needs a face layer.');
    expect(reasonsOf(recipeJson(r => { r.layers.push({ id: 'face-2', type: 'face', attrs: {} }); }))).toContain('layers: at most one face layer (found 2).');
    expect(reasonsOf(recipeJson(r => { r.layers.push({ id: 'bad', type: 'lottie', attrs: {} }); }))[0]).toContain('expected one of');
    expect(reasonsOf(recipeJson(r => { r.layers[0].attrs.unknownAttr = 42; }))[0]).toContain('unknown attribute');
    expect(reasonsOf(recipeJson(r => { r.layers[0].attrs.mark = 'not-a-hex'; }))[0]).toContain('expected #rrggbb');
  });
});

describe('Marker Kit defaults, contrast, motion & sibling offsets', () => {
  it('holds mark contrast >= 3:1 and glyph contrast >= 4.4:1 (owner omp light 4.44:1; >= 4.5:1 for all others)', () => {
    for (const kind of [
      'omp', 'claude', 'codex', 'cursor', 'other', 'unknown',
      'gemini', 'copilot', 'amp', 'aider', 'opencode', 'cline', 'windsurf', 'droid', 'goose',
    ] as const) {
      const seeds = resolveSeeds(kind);
      for (const scheme of ['light', 'dark'] as const) {
        const pal = resolvePalette({ mark: null, inkStep: .07, shift: null, accentLift: null, accentChroma: .12, lineMix: null }, kind, scheme, seeds.look);
        const gc = glyphColour([pal.base, pal.ink1, pal.ink2], 4.5);
        const floor = kind === 'omp' && scheme === 'light' ? 4.4 : 4.5;
        expect(gc.ratio, `${kind}/${scheme} glyph contrast`).toBeGreaterThanOrEqual(floor);
        expect(contrast(gc.colour, pal.base)).toBeGreaterThanOrEqual(floor);
      }
    }
    expect(rgbToHex(defaultMarks.codex.light)).toBe('#b55f00');
    for (const hex of ['#f0f0f0', '#ffee00', '#808080', '#c27a1a']) {
      const pair = markPair(hex);
      expect(contrast(pair.light, lightWorst), `${hex} light vs lightWorst`).toBeGreaterThanOrEqual(3.06);
      expect(contrast([255, 255, 255], pair.light), `${hex} white symbol contrast`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('produces deterministic sibling offsets with 1-pleat phase shift and alternating tabSide', () => {
    const base = resolveSeeds('omp');
    const s0 = resolveSibling(base, 0);
    const s1 = resolveSibling(base, 1);
    const s2 = resolveSibling(base, 2);
    expect(s0).toEqual(base);
    expect(s1.phase).toBeCloseTo((base.phase + Math.PI / (2 * base.fold)) % (Math.PI * 2), 10);
    expect(s1.look.tabSide).toBe(-base.look.tabSide);
    expect(s2.phase).toBeCloseTo((base.phase + 2 * Math.PI / (2 * base.fold)) % (Math.PI * 2), 10);
    expect(s2.look.tabSide).toBe(base.look.tabSide);
    // Deterministic across calls
    expect(resolveSibling(resolveSeeds('omp'), 1)).toEqual(s1);
  });

  it('freezes idle and listening channels under reduced motion and keeps finite values across states', () => {
    const seeds = resolveSeeds('omp');
    const timings = resolveMotion({
      preset: 'r4', travel: null, ease: null, fadeIn: null, cardIn: null, cardOut: null, arriving: null, acting: null,
      idleStep: null, idlePeriod: 2, idleSteps: 2, breathe: null, ringFloor: .41, tuck: null,
      actBandEnd: .85, actTuckStart: .5, arriveBlink: 'none', blinkDelay: .05, blinkDur: .06, blinkGap: .04,
      idleTurn: 1, listenDepth: 1.15, actPunch: .65, actTurn: 1, arriveShrink: .56,
    });
    const rule = { moving: false, tuck: 0, hold: .2 };
    const idleA = channelsFor('idle', 0, seeds.look, true, timings, rule, true);
    const idleB = channelsFor('idle', 0.75, seeds.look, true, timings, rule, true);
    expect(idleA).toEqual(idleB);
    expect(idleA.hop).toBe(0);

    const listenA = channelsFor('listening', 0, seeds.look, true, timings, rule, true);
    const listenB = channelsFor('listening', 1.1, seeds.look, true, timings, rule, true);
    expect(listenA).toEqual(listenB);
    expect(listenA.lit).toBe(1);

    for (const state of iconStates) {
      for (const t of [0, 0.25, 0.6, 1.5]) {
        const ch = channelsFor(state, t, seeds.look, false, timings, rule, true);
        expect(Number.isFinite(ch.hop)).toBe(true);
        expect(Number.isFinite(ch.ring)).toBe(true);
        expect(Number.isFinite(ch.bandGain)).toBe(true);
        expect(Number.isFinite(ch.travel)).toBe(true);
      }
    }
  });
});

describe('agent looks storage & overrides', () => {
  afterEach(() => {
    setAgentEffects(true);
    for (const k of [...knownKinds, 'custom-bot']) resetAgentOverrides(k);
    loadAssignedArt({});
  });

  it('parses settings defensively, dropping invalid hexes, normalising symbols, and capping entries at 32', () => {
    expect(parseAgentLooks(null)).toEqual({ effects: true, colours: {}, symbols: {} });
    expect(parseAgentLooks('{bad json')).toEqual({ effects: true, colours: {}, symbols: {} });
    expect(parseAgentLooks(JSON.stringify({
      effects: false,
      colours: { omp: '#ABCDEF', bad: 'red', '': '#123456' },
      symbols: { omp: '  π!\n', empty: '   ' },
    }))).toEqual({
      effects: false,
      colours: { omp: '#abcdef' },
      symbols: { omp: 'π!' },
    });
    const manyColours: Record<string, string> = {};
    for (let i = 0; i < 40; i++) manyColours[`k${i}`] = '#112233';
    const parsed = parseAgentLooks(JSON.stringify({ colours: manyColours }));
    expect(Object.keys(parsed.colours)).toHaveLength(32);
    expect(normaliseSymbol('  abc  ')).toBe('ab');
  });

  it('tracks assigned custom recipes, colour/symbol overrides, and defaults cleanly', () => {
    expect(knownKinds).toEqual([
      'omp', 'claude', 'codex', 'cursor',
      'gemini', 'copilot', 'amp', 'aider', 'opencode', 'cline', 'windsurf', 'droid', 'goose',
      'other',
    ]);
    expect(kindLabels.claude).toBe('Claude Code');
    expect(kindLabels.gemini).toBe('Gemini CLI');
    expect(toneOf('cursor')).toBe('cursor');
    expect(toneOf('gemini')).toBe('gemini');
    expect(toneOf('unknown')).toBe('other');
    expect(looping).toEqual({ idle: true, listening: true, acting: false, arriving: false });
    expect(settlesTo).toEqual({ idle: 'idle', listening: 'listening', acting: 'listening', arriving: 'idle' });
    expect(defaultSymbolFor('omp')).toBe('π');
    expect(defaultSymbolFor('claude')).toBe('¶');
    expect(defaultSymbolFor('codex')).toBe('§');
    expect(defaultSymbolFor('cursor')).toBe('†');
    expect(defaultColourHex('omp', 'light')).toBe('#17876f');

    const custom: Recipe = { ...defaultRecipes.codex, name: 'my-codex' };
    expect(assignArt('codex', JSON.stringify(custom))).toMatchObject({ ok: true });
    expect(hasAssignedArt('codex')).toBe(true);
    expect(artFor('codex').name).toBe('my-codex');
    expect(hasAssignedArt('claude')).toBe(false);
    expect(artFor('claude').name).toBe(defaultRecipes.claude.name);

    expect(assignArt('codex', '{"v": 2}')).toMatchObject({ ok: false });
    expect(hasAssignedArt('codex')).toBe(false);

    loadAssignedArt({ cursor: JSON.stringify(defaultRecipes.cursor), omp: 'garbage' });
    expect([hasAssignedArt('cursor'), hasAssignedArt('omp')]).toEqual([true, false]);

    setAgentColour('omp', '#3d6fff');
    setAgentSymbol('omp', 'Ω');
    expect(agentLooks().colours.omp).toBe('#3d6fff');
    expect(agentLooks().symbols.omp).toBe('Ω');
    resetAgentOverrides('omp');
    expect(agentLooks().colours.omp).toBeUndefined();
    expect(agentLooks().symbols.omp).toBeUndefined();
  });
});

describe('agentIcon component & shared clock lifecycle', () => {
  let originalMatchMedia: typeof window.matchMedia;
  let reducedMatches = false;

  const installMatchMedia = () => {
    originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion') ? reducedMatches : false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
  };

  afterEach(() => {
    reducedMatches = false;
    if (originalMatchMedia) {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: originalMatchMedia });
    }
    setAgentEffects(true);
    loadAssignedArt({});
    vi.useRealTimers();
  });

  it('mounts a procedural canvas icon, exposes setState/destroy, and cleans up the shared clock', () => {
    installMatchMedia();
    const icon = agentIcon({ kind: 'claude', name: 'Claude Code' }, { size: 30, state: 'listening' });
    expect(icon.dataset).toMatchObject({ agent: 'claude', art: 'procedural', state: 'listening', effects: 'on' });
    expect(icon.style.getPropertyValue('--size')).toBe('30px');
    expect(icon.getAttribute('aria-label')).toBe('Claude Code');
    expect(icon.querySelector('canvas')).not.toBeNull();
    expect(activeClockCount()).toBe(1);

    icon.setState('acting');
    expect(icon.dataset.state).toBe('acting');

    const other = agentIcon({ kind: 'my-bot', name: 'Night Shift' }, { size: 18 });
    expect(other.dataset).toMatchObject({ agent: 'other', art: 'procedural', state: 'idle' });
    expect(activeClockCount()).toBe(2);

    icon.destroy();
    other.destroy();
    expect(activeClockCount()).toBe(0);
  });

  it('runs zero clock timers when effects are turned off', () => {
    installMatchMedia();
    setAgentEffects(false);
    const icon = agentIcon({ kind: 'omp', name: 'omp' }, { size: 20, state: 'listening' });
    expect(icon.dataset.effects).toBe('off');
    expect(activeClockCount()).toBe(0);

    setAgentEffects(true);
    expect(icon.dataset.effects).toBe('on');
    expect(activeClockCount()).toBe(1);

    setAgentEffects(false);
    expect(icon.dataset.effects).toBe('off');
    expect(activeClockCount()).toBe(0);
    icon.destroy();
  });

  it('keeps zero idle rAF clock under prefers-reduced-motion and settles one-shots via settlesTo', () => {
    vi.useFakeTimers();
    reducedMatches = true;
    installMatchMedia();
    const icon = agentIcon({ kind: 'omp', name: 'omp' }, { size: 30, state: 'idle' });
    expect(activeClockCount()).toBe(0);

    icon.setState('acting');
    expect(icon.dataset.state).toBe('acting');
    expect(activeClockCount()).toBe(0);
    vi.advanceTimersByTime(1500);
    expect(icon.dataset.state).toBe('listening');

    icon.setState('arriving');
    expect(icon.dataset.state).toBe('arriving');
    vi.advanceTimersByTime(2000);
    expect(icon.dataset.state).toBe('idle');
    expect(activeClockCount()).toBe(0);

    icon.destroy();
  });

  it('pauses the shared rAF clock when document.hidden becomes true and resumes on visibility', () => {
    installMatchMedia();
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 42);
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const icon = agentIcon({ kind: 'claude', name: 'Claude Code' }, { size: 20, state: 'idle' });
    expect(rafSpy).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(cafSpy).toHaveBeenCalledWith(42);

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(rafSpy).toHaveBeenCalledTimes(2);

    icon.destroy();
    rafSpy.mockRestore();
    cafSpy.mockRestore();
  });
});
