// Connected-agent presence overlay:
// - Right-edge 20 px agent dock (40 px pitch: 30 px button + 10 px gap), mounted only when Agent control is on
// - Deterministic 30 px floating agent marker beside the shown passage or search hit
// - Focus Halo overlay (brief pulse -> quiet hairline) for matched passages; clickable compact card below the icon to return to dock
import { agentIcon, agentLooks, toneOf, type AgentIconElement, type IconState } from './agent-appearance';
import type { AgentAction, AgentEntry } from './control';
import type { Format } from './types';

export interface PreviewFeed {
  agents(): readonly AgentEntry[];
  subscribeAgents(listener: (agents: readonly AgentEntry[]) => void): () => void;
  subscribeActions(listener: (action: AgentAction) => void): () => void;
}

export interface ActiveSurfaceInfo {
  host(): HTMLElement | undefined;
  format(): Format | undefined;
  positionLabel(): string | undefined;
}

const IMAGE_FORMATS = new Set<string>(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg']);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const snapCell = (px: number) => Math.round(px / 2) * 2;
const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const motionDisabled = () => prefersReducedMotion() || !agentLooks().effects;

interface BoxRect { left: number; top: number; width: number; height: number }

interface ResolvedAnchor {
  /** Center coordinate where the 30 px agent icon lands. */
  x: number;
  y: number;
  /** Matched passage box when the agent highlighted a search hit; null when landing beside the page/block top. */
  target: BoxRect | null;
  /** Which side of `target` the icon landed on. */
  side: 'right' | 'left';
  badge: string;
}

function collectEpubIframes(host: HTMLElement): HTMLIFrameElement[] {
  const out: HTMLIFrameElement[] = [];
  const pushFrom = (root: ParentNode | null | undefined) => {
    if (!root) return;
    for (const f of Array.from(root.querySelectorAll('iframe'))) out.push(f);
  };
  pushFrom(host);
  for (const fv of Array.from(host.querySelectorAll('foliate-view'))) {
    pushFrom(fv);
    pushFrom((fv as HTMLElement & { shadowRoot: ShadowRoot | null }).shadowRoot);
  }
  return out;
}

function resolveDocumentAnchor(surface: ActiveSurfaceInfo): ResolvedAnchor | null {
  const host = surface.host();
  const fmt = surface.format();
  if (!host || !fmt) return null;

  const posLabel = surface.positionLabel();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pane = host.getBoundingClientRect();
  const safeLeft = Math.max(28, pane.left + 28);
  const safeRight = Math.min(pane.right - 28, vw - 96);
  const safeTop = Math.max(62, pane.top + 34);
  const safeBottom = Math.min(pane.bottom - 38, vh - 46);

  const finalize = (x: number, y: number, target: BoxRect | null, badge: string): ResolvedAnchor => {
    const cx = clamp(x, safeLeft, Math.max(safeLeft, safeRight));
    const cy = clamp(y, safeTop, Math.max(safeTop, safeBottom));
    const side: 'right' | 'left' = target ? (cx >= target.left + target.width / 2 ? 'right' : 'left') : 'right';
    return { x: cx, y: cy, target, side, badge };
  };

  // --- 1. PDF ---
  if (fmt === 'pdf') {
    const markers = Array.from(host.querySelectorAll<HTMLElement>('.search-marker'));
    const visibleHit = markers.find(m => {
      const r = m.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom >= pane.top && r.top <= pane.bottom;
    });
    if (visibleHit) {
      const hr = visibleHit.getBoundingClientRect();
      const page = visibleHit.closest<HTMLElement>('.pdf-page');
      const pr = page?.getBoundingClientRect();
      const target: BoxRect = { left: hr.left - 3, top: hr.top - 3, width: hr.width + 6, height: Math.max(18, hr.height + 6) };
      const gutterX = pr && pr.right + 26 <= safeRight ? pr.right + 24 : hr.right + 28;
      return finalize(gutterX, hr.top + hr.height / 2, target, posLabel ?? 'PDF');
    }

    const pages = Array.from(host.querySelectorAll<HTMLElement>('.pdf-page'));
    let bestPage: HTMLElement | undefined;
    let bestOverlap = -1;
    for (const pg of pages) {
      const r = pg.getBoundingClientRect();
      const ov = Math.max(0, Math.min(r.bottom, pane.bottom) - Math.max(r.top, pane.top));
      if (ov > bestOverlap) { bestOverlap = ov; bestPage = pg; }
    }
    if (bestPage) {
      const pr = bestPage.getBoundingClientRect();
      const y = clamp(Math.max(pr.top + 36, safeTop), safeTop, safeBottom);
      const rightGutter = safeRight - pr.right;
      const leftGutter = pr.left - safeLeft;
      const x = rightGutter >= 26 ? pr.right + 22 : leftGutter >= 26 ? pr.left - 22 : safeRight - 8;
      return finalize(x, y, null, posLabel ?? 'PDF');
    }
    return finalize(safeRight - 10, safeTop + 24, null, posLabel ?? 'PDF');
  }

  // --- 2. EPUB ---
  if (fmt === 'epub') {
    const iframes = collectEpubIframes(host);
    for (const iframe of iframes) {
      const ir = iframe.getBoundingClientRect();
      if (ir.width <= 0 || ir.height <= 0 || ir.right < pane.left || ir.left > pane.right) continue;
      try {
        const hit = iframe.contentDocument?.querySelector<HTMLElement>('mark.search-hit');
        if (hit) {
          const hr = hit.getBoundingClientRect();
          const target: BoxRect = { left: ir.left + hr.left - 3, top: ir.top + hr.top - 3, width: hr.width + 6, height: Math.max(20, hr.height + 6) };
          return finalize(Math.min(ir.right + 20, target.left + target.width + 28), target.top + target.height / 2, target, posLabel ?? 'EPUB');
        }
      } catch {
        // Ignore cross-origin frame
      }
    }
    const visibleFrame = iframes.find(f => {
      const r = f.getBoundingClientRect();
      return r.width > 40 && r.height > 40 && r.right > pane.left && r.left < pane.right;
    });
    const refRect = visibleFrame?.getBoundingClientRect() ?? pane;
    const x = refRect.right + 20 <= safeRight ? refRect.right + 18 : safeRight - 8;
    return finalize(x, Math.max(refRect.top + 36, safeTop), null, posLabel ?? 'EPUB');
  }

  // --- 3. IMAGE ---
  if (IMAGE_FORMATS.has(fmt)) {
    const img = host.querySelector<HTMLElement>('.image-frame img, .image-frame svg, .image-frame');
    if (img) {
      const ir = img.getBoundingClientRect();
      const x = ir.right + 22 <= safeRight ? ir.right + 20 : Math.min(ir.right, safeRight) - 14;
      const y = Math.max(ir.top + 32, safeTop);
      return finalize(x, y, null, 'Image');
    }
    return finalize(safeRight - 14, safeTop + 24, null, 'Image');
  }

  // --- 4. MARKDOWN / TEXT ---
  const hit = host.querySelector<HTMLElement>('mark.search-hit');
  if (hit) {
    const hr = hit.getBoundingClientRect();
    if (hr.bottom >= pane.top && hr.top <= pane.bottom) {
      const col = host.querySelector<HTMLElement>('.reader-text-content');
      const cr = col?.getBoundingClientRect();
      const target: BoxRect = { left: hr.left - 3, top: hr.top - 3, width: hr.width + 6, height: Math.max(20, hr.height + 6) };
      const x = cr && cr.right + 24 <= safeRight ? cr.right + 22 : hr.right + 26;
      return finalize(x, hr.top + hr.height / 2, target, posLabel ?? fmt.toUpperCase());
    }
  }
  const col = host.querySelector<HTMLElement>('.reader-text-content');
  const cr = col?.getBoundingClientRect();
  const firstVisible = col ? Array.from(col.querySelectorAll<HTMLElement>('p, h1, h2, h3, li, blockquote, pre')).find(el => {
    const r = el.getBoundingClientRect();
    return r.height >= 16 && r.bottom >= safeTop && r.top <= safeBottom;
  }) : undefined;
  const br = firstVisible?.getBoundingClientRect();
  const y = br ? br.top + Math.min(br.height / 2, 24) : safeTop + 24;
  const x = cr && cr.right + 26 <= safeRight ? cr.right + 22 : safeRight - 10;
  return finalize(x, y, null, posLabel ?? fmt.toUpperCase());
}

export function mountAgentPresencePreview(
  workspace: HTMLElement,
  feed: PreviewFeed,
  surface: ActiveSurfaceInfo,
): () => void {
  // 1. Right-edge 20 px agent dock (40 px pitch: 30 px item + 10 px gap)
  const dock = document.createElement('aside');
  dock.className = 'agent-preview-dock';
  dock.setAttribute('aria-label', 'Connected agents');

  const listEl = document.createElement('div');
  listEl.className = 'agent-preview-stack';

  // 2. Focus Halo document overlay (target box + leader tether; shown only for matched passages)
  const indicator = document.createElement('div');
  indicator.className = 'agent-indicator-layer';
  indicator.hidden = true;

  const targetBox = document.createElement('div');
  targetBox.className = 'agent-target-box';

  const tether = document.createElement('div');
  tether.className = 'agent-tether';

  indicator.append(targetBox, tether);

  // 3. Floating 30 px agent carrier + compact clickable card below the icon
  const flyer = document.createElement('div');
  flyer.className = 'agent-flyer';
  flyer.hidden = true;

  const flyerCard = document.createElement('button');
  flyerCard.type = 'button';
  flyerCard.className = 'agent-flyer-card';
  flyerCard.title = 'Back';
  const flyerName = document.createElement('span');
  flyerName.className = 'agent-flyer-name';
  const flyerBadge = document.createElement('span');
  flyerBadge.className = 'agent-flyer-badge';
  flyerCard.append(flyerName, flyerBadge);

  const slots = new Map<string, { icon: AgentIconElement; btn: HTMLButtonElement; kind: string; name: string }>();
  let flyerIcon: AgentIconElement | null = null;
  let flyerKey = '';
  let flyerKind = '';
  let flyerAgentName = '';
  let flyerPos = { x: 0, y: 0 };
  let landed = false;
  let flightRaf: number | null = null;
  let trackRaf: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let actionTimer: ReturnType<typeof setTimeout> | null = null;
  const lastActionAt = new Map<string, number>();

  const syncMotionFlag = () => {
    const off = motionDisabled();
    if (off) {
      indicator.dataset.motion = 'off';
      flyer.dataset.motion = 'off';
    } else {
      delete indicator.dataset.motion;
      delete flyer.dataset.motion;
    }
    return off;
  };

  const cancelFlight = () => {
    if (flightRaf !== null) { cancelAnimationFrame(flightRaf); flightRaf = null; }
    if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null; }
    if (actionTimer !== null) { clearTimeout(actionTimer); actionTimer = null; }
  };

  const applyFlyerPosition = (x: number, y: number) => {
    flyerPos = { x, y };
    flyer.style.transform = `translate3d(${snapCell(x - 15)}px, ${snapCell(y - 15)}px, 0)`;
  };

  const renderIndicator = (anchor: ResolvedAnchor, pulseFresh: boolean) => {
    const tone = toneOf(flyerKind);
    const noMotion = syncMotionFlag();
    indicator.dataset.agent = tone;
    indicator.dataset.side = anchor.side;
    flyer.dataset.agent = tone;

    if (!anchor.target) {
      targetBox.hidden = true;
      tether.hidden = true;
      indicator.classList.remove('is-active');
      indicator.hidden = true;
      return;
    }

    const { left, top, width, height } = anchor.target;
    targetBox.hidden = false;
    targetBox.style.left = `${left.toFixed(1)}px`;
    targetBox.style.top = `${top.toFixed(1)}px`;
    targetBox.style.width = `${width.toFixed(1)}px`;
    targetBox.style.height = `${height.toFixed(1)}px`;

    const edgeX = anchor.side === 'right' ? left + width : left;
    const iconEdgeX = anchor.side === 'right' ? anchor.x - 18 : anchor.x + 18;
    const tLeft = Math.min(edgeX, iconEdgeX);
    const tWidth = Math.max(0, Math.abs(iconEdgeX - edgeX));
    tether.style.left = `${tLeft.toFixed(1)}px`;
    tether.style.top = `${anchor.y.toFixed(1)}px`;
    tether.style.width = `${tWidth.toFixed(1)}px`;
    tether.hidden = tWidth < 4;

    indicator.hidden = false;
    if (pulseFresh && !noMotion) {
      indicator.classList.remove('is-active');
      void indicator.offsetWidth;
      indicator.classList.add('is-active');
    } else {
      indicator.classList.add('is-active');
    }
  };

  const dismissToDock = () => {
    cancelFlight();
    landed = false;
    indicator.classList.remove('is-active');
    indicator.hidden = true;
    flyerCard.classList.remove('is-shown');
    if (flyer.hidden || !flyerKey) return;

    const finishDismiss = () => {
      flightRaf = null;
      flyer.hidden = true;
      flyerIcon?.destroy();
      flyerIcon = null;
      highlightActive(undefined);
    };
    if (syncMotionFlag()) {
      finishDismiss();
      return;
    }

    const from = { ...flyerPos };
    const dest = dockOriginFor(flyerKey);
    const dx = dest.x - from.x;
    const dy = dest.y - from.y;
    const start = performance.now();
    const durMs = 420;
    flyerIcon?.setState('arriving');

    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / durMs);
      const p = easeInOutCubic(raw);
      applyFlyerPosition(from.x + dx * p, from.y + dy * p);
      if (raw < 1) {
        flightRaf = requestAnimationFrame(step);
      } else {
        finishDismiss();
      }
    };
    flightRaf = requestAnimationFrame(step);
  };
  flyerCard.onclick = dismissToDock;

  const syncLandedPosition = () => {
    if (!landed || flyer.hidden || flightRaf !== null) return;
    if (trackRaf !== null) return;
    trackRaf = requestAnimationFrame(() => {
      trackRaf = null;
      if (!landed || flyer.hidden || flightRaf !== null) return;
      const anchor = resolveDocumentAnchor(surface);
      if (!anchor) return;
      applyFlyerPosition(anchor.x, anchor.y);
      renderIndicator(anchor, false);
      flyerName.textContent = flyerAgentName;
      flyerBadge.textContent = anchor.badge;
    });
  };
  workspace.addEventListener('scroll', syncLandedPosition, true);
  window.addEventListener('resize', syncLandedPosition);

  const dockOriginFor = (key: string) => {
    const slot = slots.get(key);
    if (slot) {
      const r = slot.btn.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: window.innerWidth - 40, y: window.innerHeight * 0.45 };
  };

  const flyAgent = (
    agent: { kind: string; name: string },
    mode: 'arrive' | 'glide',
  ) => {
    const dest = resolveDocumentAnchor(surface);
    if (!dest) return;

    cancelFlight();
    landed = false;
    indicator.classList.remove('is-active');
    indicator.hidden = true;

    const key = `${agent.kind}:${agent.name}`;
    const from =
      mode === 'glide' && !flyer.hidden && flyerKey === key
        ? { ...flyerPos }
        : dockOriginFor(key);

    const dx = dest.x - from.x;
    const dy = dest.y - from.y;
    const carryDir = Math.hypot(dx, dy) > 2 ? Math.atan2(dy, dx) : Math.atan2(-0.45, 1.1);

    flyerIcon?.destroy();
    flyerIcon = agentIcon(agent, {
      size: 30,
      state: mode === 'arrive' ? 'arriving' : 'acting',
      ribbon: 22,
      carryDir,
    });
    flyerKey = key;
    flyerKind = agent.kind;
    flyerAgentName = agent.name;
    flyer.dataset.agent = toneOf(agent.kind);
    flyerName.textContent = agent.name;
    flyerBadge.textContent = dest.badge;
    flyerCard.setAttribute('aria-label', `${agent.name}: back to dock`);
    flyerCard.classList.remove('is-shown');
    flyer.replaceChildren(flyerIcon, flyerCard);
    flyer.hidden = false;

    const noMotion = syncMotionFlag();
    const finishLand = () => {
      flightRaf = null;
      landed = true;
      applyFlyerPosition(dest.x, dest.y);
      renderIndicator(dest, true);
      flyerCard.classList.add('is-shown');
      flyerIcon?.setState('acting');
      settleTimer = setTimeout(() => {
        flyerIcon?.setState('listening');
      }, 950);
    };

    if (noMotion) {
      finishLand();
      return;
    }

    const durMs = mode === 'arrive' ? 450 : 320;
    const start = performance.now();

    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / durMs);
      const p = mode === 'arrive' ? easeOutCubic(raw) : easeInOutCubic(raw);
      applyFlyerPosition(from.x + dx * p, from.y + dy * p);

      if (raw < 1) {
        flightRaf = requestAnimationFrame(step);
      } else {
        finishLand();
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
    btn.title = `${agent.name} — click to locate on active document`;
    const icon = agentIcon(agent, { size: 20, state: initialState });
    btn.append(icon);
    btn.onclick = () => {
      highlightActive(key);
      icon.setState('acting');
      flyAgent(agent, flyerKey === key && !flyer.hidden ? 'glide' : 'arrive');
    };
    listEl.append(btn);
    const entry = { icon, btn, kind: agent.kind, name: agent.name };
    slots.set(key, entry);
    dock.hidden = slots.size === 0;
    return entry;
  };

  const highlightActive = (activeKey?: string) => {
    for (const [k, s] of slots) s.btn.classList.toggle('is-active', k === activeKey);
  };

  dock.append(listEl);
  dock.hidden = true;
  workspace.append(indicator, dock, flyer);

  const syncFromFeed = (agents: readonly AgentEntry[]) => {
    const seen = new Set<string>();
    for (const ag of agents) {
      if (ag.kind === 'other' && ag.name === 'language_server') continue;
      const key = `${ag.kind}:${ag.name}`;
      seen.add(key);
      const isNew = !slots.has(key);
      const slot = ensureSlot(ag, isNew ? 'arriving' : ag.listening ? 'listening' : 'idle');
      if (!isNew) {
        if (ag.listening) slot.icon.setState('listening');
        else if (slot.icon.dataset.state === 'listening') slot.icon.setState('idle');
      }
    }
    for (const [key, slot] of slots) {
      if (!seen.has(key)) {
        slot.icon.destroy();
        slot.btn.remove();
        slots.delete(key);
        if (flyerKey === key) dismissToDock();
      }
    }
    dock.hidden = slots.size === 0;
  };

  const unsubAgents = feed.subscribeAgents(syncFromFeed);
  const unsubActions = feed.subscribeActions(action => {
    const key = `${action.agent.kind}:${action.agent.name}`;
    const now = Date.now();
    const isArrival = (action.method === 'show' || action.method === 'brief') && Boolean(action.path || action.target);

    if (!isArrival) {
      if (!flyer.hidden && flyerKey === key) {
        if (now - (lastActionAt.get(key) ?? 0) < 300) return;
        lastActionAt.set(key, now);
        flyerIcon?.setState('acting');
      }
      return;
    }

    // Arrival overrides any running acting one-shot; coalesce only back-to-back arrivals within 300 ms
    if (actionTimer !== null && now - (lastActionAt.get(key) ?? 0) < 300) return;
    lastActionAt.set(key, now);

    const slot = ensureSlot(action.agent, 'arriving');
    highlightActive(key);
    slot.icon.setState('acting');
    if (actionTimer !== null) clearTimeout(actionTimer);
    actionTimer = setTimeout(() => {
      actionTimer = null;
      flyAgent(action.agent, flyerKey === key && !flyer.hidden ? 'glide' : 'arrive');
    }, 80);
  });
  syncFromFeed(feed.agents());

  return () => {
    cancelFlight();
    if (trackRaf !== null) cancelAnimationFrame(trackRaf);
    workspace.removeEventListener('scroll', syncLandedPosition, true);
    window.removeEventListener('resize', syncLandedPosition);
    unsubAgents();
    unsubActions();
    flyerIcon?.destroy();
    for (const s of slots.values()) s.icon.destroy();
    indicator.remove();
    dock.remove();
    flyer.remove();
  };
}
