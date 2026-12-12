// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountAgentPresencePreview, type PreviewFeed } from '../src/agent-presence-preview';
import { setAgentEffects } from '../src/agent-appearance';
import type { AgentAction, AgentEntry } from '../src/control';

function createMockFeed(): PreviewFeed & {
  pushAgents(list: AgentEntry[]): void;
  pushAction(action: AgentAction): void;
} {
  let current: AgentEntry[] = [];
  const agentSubs = new Set<(a: readonly AgentEntry[]) => void>();
  const actionSubs = new Set<(a: AgentAction) => void>();
  return {
    agents: () => current,
    subscribeAgents(fn) { agentSubs.add(fn); return () => { agentSubs.delete(fn); }; },
    subscribeActions(fn) { actionSubs.add(fn); return () => { actionSubs.delete(fn); }; },
    pushAgents(list) { current = list; for (const fn of agentSubs) fn(list); },
    pushAction(action) { for (const fn of actionSubs) fn(action); },
  };
}

describe('agent presence overlay', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    setAgentEffects(true);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('mounts zero slots when feed is empty, has no demo buttons, and syncs add/remove from feed', () => {
    const workspace = document.createElement('div');
    document.body.append(workspace);
    const feed = createMockFeed();
    const handle = mountAgentPresencePreview(workspace, feed, {
      host: () => workspace,
      format: () => 'md',
      positionLabel: () => 'Top',
    });

    const dock = workspace.querySelector<HTMLElement>('.agent-preview-dock')!;
    expect(dock.hidden).toBe(true);
    expect(workspace.querySelectorAll('.agent-preview-item')).toHaveLength(0);
    expect(workspace.querySelector('.agent-preview-controls')).toBeNull();
    expect(workspace.querySelector('.agent-preview-styles')).toBeNull();

    feed.pushAgents([{ kind: 'omp', name: 'omp', pid: 1, listening: false, firstSeen: 1, lastRequest: 1 }]);
    expect(dock.hidden).toBe(false);
    expect(workspace.querySelectorAll('.agent-preview-item')).toHaveLength(1);

    feed.pushAgents([]);
    expect(dock.hidden).toBe(true);
    expect(workspace.querySelectorAll('.agent-preview-item')).toHaveLength(0);

    handle.destroy();
    expect(workspace.querySelector('.agent-preview-dock')).toBeNull();
  });

  it('only triggers arrival flights on show/brief with path or target and coalesces within 300ms', () => {
    vi.useFakeTimers();
    const workspace = document.createElement('div');
    document.body.append(workspace);
    const feed = createMockFeed();
    const handle = mountAgentPresencePreview(workspace, feed, {
      host: () => workspace,
      format: () => 'md',
      positionLabel: () => 'Top',
    });

    const omp = { kind: 'omp', name: 'omp', pid: 1 };
    // Non-show/brief actions do not launch a flight when hidden
    feed.pushAction({ agent: omp, method: 'goto', path: '/a.md' });
    vi.advanceTimersByTime(150);
    expect(workspace.querySelector<HTMLElement>('.agent-flyer')!.hidden).toBe(true);

    // Advance past 300ms coalesce window, then fire show with path -> launches flight
    vi.advanceTimersByTime(350);
    feed.pushAction({ agent: omp, method: 'show', path: '/a.md' });
    vi.advanceTimersByTime(100);
    expect(workspace.querySelector<HTMLElement>('.agent-flyer')!.hidden).toBe(false);

    handle.destroy();
  });

  it('places the flyer directly with zero intermediate travel frames under reduced motion or effects off', () => {
    vi.useFakeTimers();
    setAgentEffects(false);
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const workspace = document.createElement('div');
    document.body.append(workspace);
    const feed = createMockFeed();
    const handle = mountAgentPresencePreview(workspace, feed, {
      host: () => workspace,
      format: () => 'md',
      positionLabel: () => 'Top',
    });

    feed.pushAction({ agent: { kind: 'claude', name: 'Claude Code', pid: 2 }, method: 'show', path: '/b.md' });
    vi.advanceTimersByTime(100);

    const flyer = workspace.querySelector<HTMLElement>('.agent-flyer')!;
    const card = workspace.querySelector<HTMLElement>('.agent-flyer-card')!;
    expect(flyer.hidden).toBe(false);
    expect(card.classList.contains('is-shown')).toBe(true);
    expect(rafSpy).not.toHaveBeenCalled();

    handle.destroy();
  });
});
