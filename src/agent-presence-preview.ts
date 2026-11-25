// Live movement preview for preview/marker-kit-full:
// mounts a 20 px rail dock (30 px pitch) + floating 30 px arrival badge inside #workspace,
// reacting live to `agentFeed` events and offering one-click Idle / Listen / Act / Arrive triggers.
import { agentIcon, type AgentIconElement, type IconState } from './agent-appearance';
import type { AgentAction, AgentEntry } from './control';

export interface PreviewFeed {
  agents(): readonly AgentEntry[];
  subscribeAgents(listener: (agents: readonly AgentEntry[]) => void): () => void;
  subscribeActions(listener: (action: AgentAction) => void): () => void;
}

const SHOWCASE_CAST: { kind: string; name: string }[] = [
  { kind: 'omp', name: 'omp' },
  { kind: 'claude', name: 'Claude Code' },
  { kind: 'codex', name: 'Codex' },
  { kind: 'cursor', name: 'Cursor' },
];

export function mountAgentPresencePreview(workspace: HTMLElement, feed: PreviewFeed): () => void {
  // 1. Live floating 20 px agent dock on the right edge of #workspace (30 px pitch)
  const dock = document.createElement('aside');
  dock.className = 'agent-preview-dock';
  dock.setAttribute('aria-label', 'Live agent markers preview');

  const listEl = document.createElement('div');
  listEl.className = 'agent-preview-stack';

  const controls = document.createElement('div');
  controls.className = 'agent-preview-controls';
  const stateButtons: [IconState, string][] = [
    ['idle', 'Idle'],
    ['listening', 'Listen'],
    ['acting', 'Act'],
    ['arriving', 'Arrive'],
  ];

  // 2. Floating 30 px arrival toast at top-right of #workspace
  const arrivalHost = document.createElement('div');
  arrivalHost.className = 'agent-arrival-toast';
  arrivalHost.hidden = true;

  const slots = new Map<string, { icon: AgentIconElement; btn: HTMLButtonElement; kind: string; name: string }>();
  let arrivalIcon: AgentIconElement | null = null;
  let arrivalHideTimer: ReturnType<typeof setTimeout> | null = null;
  let demoTimer: ReturnType<typeof setInterval> | null = null;

  const clearArrivalTimer = () => {
    if (arrivalHideTimer !== null) { clearTimeout(arrivalHideTimer); arrivalHideTimer = null; }
  };

  const showArrival = (agent: { kind: string; name: string }, subtitle: string) => {
    clearArrivalTimer();
    arrivalIcon?.destroy();
    arrivalIcon = agentIcon(agent, { size: 30, state: 'arriving', ribbon: 18, carryDir: Math.atan2(-0.45, 1.1) });

    const meta = document.createElement('div');
    meta.className = 'agent-arrival-meta';
    const title = document.createElement('strong');
    title.textContent = agent.name;
    const sub = document.createElement('span');
    sub.textContent = subtitle;
    meta.append(title, sub);

    arrivalHost.replaceChildren(arrivalIcon, meta);
    arrivalHost.hidden = false;
    arrivalHost.classList.remove('is-in');
    // Force reflow so CSS arrival glide restarts cleanly on repeated triggers
    void arrivalHost.offsetWidth;
    arrivalHost.classList.add('is-in');

    arrivalHideTimer = setTimeout(() => {
      arrivalHost.classList.remove('is-in');
      arrivalHideTimer = setTimeout(() => {
        arrivalHost.hidden = true;
        arrivalIcon?.destroy();
        arrivalIcon = null;
      }, 260);
    }, 4200);
  };

  const ensureSlot = (agent: { kind: string; name: string }, initialState: IconState = 'idle') => {
    const key = `${agent.kind}:${agent.name}`;
    const existing = slots.get(key);
    if (existing) return existing;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'agent-preview-item';
    btn.title = `${agent.name} — click to trigger Acting + Arrival`;
    const icon = agentIcon(agent, { size: 20, state: initialState });
    btn.append(icon);
    btn.onclick = () => {
      icon.setState('acting');
      showArrival(agent, 'acting · click preview');
    };
    listEl.append(btn);
    const entry = { icon, btn, kind: agent.kind, name: agent.name };
    slots.set(key, entry);
    return entry;
  };

  // Seed with the 4 shipping cast so movement can always be tested immediately
  for (const ag of SHOWCASE_CAST) ensureSlot(ag, 'idle');

  const setAllStates = (state: IconState) => {
    for (const s of slots.values()) s.icon.setState(state);
    if (state === 'arriving' || state === 'acting') {
      const first = slots.values().next().value;
      if (first) showArrival({ kind: first.kind, name: first.name }, `${state} · all agents`);
    }
  };

  for (const [st, label] of stateButtons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = () => {
      stopDemo();
      setAllStates(st);
    };
    controls.append(b);
  }

  const demoBtn = document.createElement('button');
  demoBtn.type = 'button';
  demoBtn.className = 'is-accent';
  demoBtn.textContent = 'Loop';
  const stopDemo = () => {
    if (demoTimer !== null) { clearInterval(demoTimer); demoTimer = null; }
    demoBtn.classList.remove('is-running');
    demoBtn.textContent = 'Loop';
  };
  const startDemo = () => {
    stopDemo();
    demoBtn.classList.add('is-running');
    demoBtn.textContent = 'Stop';
    const cast = [...slots.values()];
    let idx = 0;
    const step = () => {
      const cur = cast[idx % cast.length];
      const next = cast[(idx + 1) % cast.length];
      for (const s of cast) s.icon.setState(s === cur ? 'acting' : s === next ? 'listening' : 'idle');
      showArrival({ kind: cur.kind, name: cur.name }, 'arriving → acting');
      idx++;
    };
    step();
    demoTimer = setInterval(step, 2400);
  };
  demoBtn.onclick = () => (demoTimer !== null ? stopDemo() : startDemo());
  controls.append(demoBtn);

  dock.append(listEl, controls);
  workspace.append(dock, arrivalHost);

  const syncFromFeed = (agents: readonly AgentEntry[]) => {
    for (const ag of agents) {
      if (ag.kind === 'other' && ag.name === 'language_server') continue;
      const isNew = !slots.has(`${ag.kind}:${ag.name}`);
      const slot = ensureSlot(ag, isNew ? 'arriving' : ag.listening ? 'listening' : 'idle');
      if (!isNew) {
        if (ag.listening) slot.icon.setState('listening');
        else if (slot.icon.dataset.state === 'listening') slot.icon.setState('idle');
      }
    }
  };

  const unsubAgents = feed.subscribeAgents(syncFromFeed);
  const unsubActions = feed.subscribeActions(action => {
    const slot = ensureSlot(action.agent, 'arriving');
    slot.icon.setState('acting');
    showArrival(action.agent, `${action.method}${action.target ? ` · ${action.target}` : ''}`);
  });
  syncFromFeed(feed.agents());

  return () => {
    stopDemo();
    clearArrivalTimer();
    unsubAgents();
    unsubActions();
    arrivalIcon?.destroy();
    for (const s of slots.values()) s.icon.destroy();
    dock.remove();
    arrivalHost.remove();
  };
}
