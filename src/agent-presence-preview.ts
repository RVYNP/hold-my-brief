// Live movement preview for preview/marker-kit-full:
// - 20 px right-edge agent dock (30 px pitch)
// - Real 30 px flying/gliding agent marker that launches from the dock, arcs across the
//   reading surface with streaming tails, lands beside the document, and glides between targets.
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

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function mountAgentPresencePreview(workspace: HTMLElement, feed: PreviewFeed): () => void {
  // 1. Live right-edge 20 px agent dock (30 px pitch)
  const dock = document.createElement('aside');
  dock.className = 'agent-preview-dock';
  dock.setAttribute('aria-label', 'Live agent markers preview');

  const listEl = document.createElement('div');
  listEl.className = 'agent-preview-stack';

  const controls = document.createElement('div');
  controls.className = 'agent-preview-controls';

  // 2. Flying / gliding 30 px agent carrier overlay
  const flyer = document.createElement('div');
  flyer.className = 'agent-flyer';
  flyer.hidden = true;

  const flyerLabel = document.createElement('span');
  flyerLabel.className = 'agent-flyer-label';

  const slots = new Map<string, { icon: AgentIconElement; btn: HTMLButtonElement; kind: string; name: string }>();
  let flyerIcon: AgentIconElement | null = null;
  let flyerKind = '';
  let flyerPos = { x: 0, y: 0 };
  let flightRaf: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let demoTimer: ReturnType<typeof setInterval> | null = null;
  let targetIdx = 0;

  const cancelFlight = () => {
    if (flightRaf !== null) { cancelAnimationFrame(flightRaf); flightRaf = null; }
    if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null; }
  };

  const dockOriginFor = (key: string) => {
    const slot = slots.get(key);
    if (slot) {
      const r = slot.btn.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: window.innerWidth - 40, y: window.innerHeight * 0.45 };
  };

  const nextLandingTarget = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // Land cleanly along the right/left reading margins at distinct vertical stops
    const spots = [
      { x: Math.max(120, Math.min(w - 150, w * 0.72)), y: Math.max(110, h * 0.24) },
      { x: Math.max(120, Math.min(w - 150, w * 0.28)), y: Math.max(150, h * 0.46) },
      { x: Math.max(120, Math.min(w - 150, w * 0.68)), y: Math.max(180, h * 0.68) },
      { x: Math.max(120, Math.min(w - 150, w * 0.34)), y: Math.max(120, h * 0.30) },
    ];
    const spot = spots[targetIdx % spots.length];
    targetIdx++;
    return spot;
  };

  const flyAgent = (
    agent: { kind: string; name: string },
    mode: 'arrive' | 'glide',
    subtitle: string,
  ) => {
    cancelFlight();
    const key = `${agent.kind}:${agent.name}`;
    const dest = nextLandingTarget();
    const from =
      mode === 'glide' && !flyer.hidden && flyerKind === key
        ? { ...flyerPos }
        : dockOriginFor(key);

    const dx = dest.x - from.x;
    const dy = dest.y - from.y;
    const carryDir = Math.atan2(dy, dx);

    flyerIcon?.destroy();
    flyerIcon = agentIcon(agent, {
      size: 30,
      state: mode === 'arrive' ? 'arriving' : 'acting',
      ribbon: 22,
      carryDir,
    });
    flyerKind = key;
    flyerLabel.textContent = `${agent.name} · ${subtitle}`;
    flyerLabel.classList.remove('is-shown');
    flyer.replaceChildren(flyerIcon, flyerLabel);
    flyer.hidden = false;

    const durMs = mode === 'arrive' ? 850 : 680;
    const arcLift = Math.min(72, Math.max(28, Math.hypot(dx, dy) * 0.16));
    const start = performance.now();

    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / durMs);
      const p = mode === 'arrive' ? easeOutCubic(raw) : easeInOutCubic(raw);
      const x = from.x + dx * p;
      const y = from.y + dy * p - Math.sin(p * Math.PI) * arcLift;
      flyerPos = { x, y };
      flyer.style.transform = `translate3d(${(x - 15).toFixed(1)}px, ${(y - 15).toFixed(1)}px, 0)`;

      if (raw < 1) {
        flightRaf = requestAnimationFrame(step);
      } else {
        flightRaf = null;
        flyerLabel.classList.add('is-shown');
        flyerIcon?.setState('acting');
        settleTimer = setTimeout(() => {
          flyerIcon?.setState('listening');
        }, 950);
      }
    };

    flightRaf = requestAnimationFrame(step);
  };

  const ensureSlot = (agent: { kind: string; name: string }, initialState: IconState = 'idle') => {
    const key = `${agent.kind}:${agent.name}`;
    const existing = slots.get(key);
    if (existing) return existing;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'agent-preview-item';
    btn.title = `${agent.name} — click to fly & land`;
    const icon = agentIcon(agent, { size: 20, state: initialState });
    btn.append(icon);
    btn.onclick = () => {
      stopDemo();
      icon.setState('acting');
      flyAgent(agent, flyerKind === key && !flyer.hidden ? 'glide' : 'arrive', 'acting');
    };
    listEl.append(btn);
    const entry = { icon, btn, kind: agent.kind, name: agent.name };
    slots.set(key, entry);
    return entry;
  };

  for (const ag of SHOWCASE_CAST) ensureSlot(ag, 'idle');

  const highlightActive = (activeKey?: string) => {
    for (const [k, s] of slots) s.btn.classList.toggle('is-active', k === activeKey);
  };

  const stopDemo = () => {
    if (demoTimer !== null) { clearInterval(demoTimer); demoTimer = null; }
    demoBtn.classList.remove('is-running');
    demoBtn.textContent = 'Loop';
  };

  const addCtrl = (label: string, onClick: () => void, cls?: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (cls) b.className = cls;
    b.onclick = onClick;
    controls.append(b);
    return b;
  };

  addCtrl('Arrive', () => {
    stopDemo();
    const cast = [...slots.values()];
    const pick = cast[targetIdx % cast.length];
    highlightActive(`${pick.kind}:${pick.name}`);
    pick.icon.setState('arriving');
    flyAgent(pick, 'arrive', 'arrived');
  });

  addCtrl('Glide', () => {
    stopDemo();
    const cast = [...slots.values()];
    const pick = flyerKind
      ? slots.get(flyerKind) ?? cast[0]
      : cast[0];
    highlightActive(`${pick.kind}:${pick.name}`);
    pick.icon.setState('acting');
    flyAgent(pick, 'glide', 'glided');
  });

  addCtrl('Act', () => {
    stopDemo();
    for (const s of slots.values()) s.icon.setState('acting');
    flyerIcon?.setState('acting');
  });

  addCtrl('Listen', () => {
    stopDemo();
    for (const s of slots.values()) s.icon.setState('listening');
    flyerIcon?.setState('listening');
  });

  const demoBtn = addCtrl('Loop', () => {
    if (demoTimer !== null) {
      stopDemo();
      return;
    }
    demoBtn.classList.add('is-running');
    demoBtn.textContent = 'Stop';
    const cast = [...slots.values()];
    let stepIdx = 0;
    const tick = () => {
      const cur = cast[stepIdx % cast.length];
      const next = cast[(stepIdx + 1) % cast.length];
      const key = `${cur.kind}:${cur.name}`;
      highlightActive(key);
      for (const s of cast) s.icon.setState(s === cur ? 'acting' : s === next ? 'listening' : 'idle');
      flyAgent(cur, stepIdx % 2 === 1 && flyerKind === key ? 'glide' : 'arrive', 'arrived');
      stepIdx++;
    };
    tick();
    demoTimer = setInterval(tick, 2600);
  }, 'is-accent');

  dock.append(listEl, controls);
  workspace.append(dock, flyer);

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
    const key = `${action.agent.kind}:${action.agent.name}`;
    highlightActive(key);
    slot.icon.setState('acting');
    flyAgent(action.agent, flyerKind === key && !flyer.hidden ? 'glide' : 'arrive', action.method);
  });
  syncFromFeed(feed.agents());

  return () => {
    stopDemo();
    cancelFlight();
    unsubAgents();
    unsubActions();
    flyerIcon?.destroy();
    for (const s of slots.values()) s.icon.destroy();
    dock.remove();
    flyer.remove();
  };
}
