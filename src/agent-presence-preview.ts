// Live movement preview for preview/marker-kit-full:
// - 20 px right-edge agent dock (30 px pitch)
// - Format-aware 30 px flying/gliding agent marker that anchors to real PDF page margins &
//   search highlights, EPUB iframes & highlights, Image frame corners, and Markdown columns,
//   tracking live scroll / zoom / resize while landed.
import { agentIcon, type AgentIconElement, type IconState } from './agent-appearance';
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

const SHOWCASE_CAST: { kind: string; name: string }[] = [
  { kind: 'omp', name: 'omp' },
  { kind: 'claude', name: 'Claude Code' },
  { kind: 'codex', name: 'Codex' },
  { kind: 'cursor', name: 'Cursor' },
];

const IMAGE_FORMATS = new Set<string>(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg']);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface ResolvedAnchor {
  x: number;
  y: number;
  badge: string;
  /** True when the anchor sits near the right side of the window, so the label flips to its left. */
  labelLeft: boolean;
}

/** Finds all accessible same-origin iframes inside a foliate-view (including its shadowRoot). */
function collectEpubIframes(host: HTMLElement): HTMLIFrameElement[] {
  const out: HTMLIFrameElement[] = [];
  const pushFrom = (root: ParentNode | null | undefined) => {
    if (!root) return;
    for (const f of Array.from(root.querySelectorAll('iframe'))) out.push(f);
  };
  pushFrom(host);
  for (const fv of Array.from(host.querySelectorAll('foliate-view'))) {
    pushFrom(fv);
    pushFrom(fv.shadowRoot);
    const paginator = fv.shadowRoot?.querySelector('foliate-paginator, foliate-fxl');
    pushFrom(paginator?.shadowRoot);
  }
  return out;
}

/** Computes a clean landing coordinate anchored to the active document's real surface or search highlight. */
function resolveDocumentAnchor(surface: ActiveSurfaceInfo, stopIdx: number): ResolvedAnchor {
  const host = surface.host();
  const fmt = surface.format();
  const posLabel = surface.positionLabel();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!host || !fmt) {
    // Home screen / no open document: land cleanly along the upper-right workspace area
    const stops = [
      { x: Math.max(140, vw * 0.72), y: Math.max(115, vh * 0.25) },
      { x: Math.max(140, vw * 0.30), y: Math.max(150, vh * 0.45) },
      { x: Math.max(140, vw * 0.68), y: Math.max(180, vh * 0.65) },
    ];
    const p = stops[stopIdx % stops.length];
    return { x: p.x, y: p.y, badge: 'home', labelLeft: p.x > vw - 220 };
  }

  const pane = host.getBoundingClientRect();
  const safeLeft = Math.max(28, pane.left + 28);
  const safeRight = Math.min(pane.right - 28, vw - 92);
  const safeTop = Math.max(62, pane.top + 34);
  const safeBottom = Math.min(pane.bottom - 36, vh - 46);

  const finalize = (x: number, y: number, badge: string): ResolvedAnchor => {
    const cx = clamp(x, safeLeft, Math.max(safeLeft, safeRight));
    const cy = clamp(y, safeTop, Math.max(safeTop, safeBottom));
    return { x: cx, y: cy, badge, labelLeft: cx > vw - 230 };
  };

  const vFracs = [0.22, 0.50, 0.74];
  const vFrac = vFracs[stopIdx % vFracs.length];

  // --- 1. PDF ---
  if (fmt === 'pdf') {
    // Priority 1: active search highlight (.search-marker)
    const markers = Array.from(host.querySelectorAll<HTMLElement>('.search-marker'));
    const visibleHit = markers.find(m => {
      const r = m.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom >= pane.top && r.top <= pane.bottom;
    });
    if (visibleHit) {
      const hr = visibleHit.getBoundingClientRect();
      const page = visibleHit.closest<HTMLElement>('.pdf-page');
      const pr = page?.getBoundingClientRect();
      const gutterX = pr && pr.right + 22 <= safeRight ? pr.right + 20 : hr.right + 22;
      return finalize(gutterX, hr.top + hr.height / 2, `PDF highlight${posLabel ? ` · ${posLabel}` : ''}`);
    }

    // Priority 2: visible .pdf-page (perch cleanly in outer paper margin, never over page text)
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
      const visTop = Math.max(pr.top, safeTop);
      const visBot = Math.min(pr.bottom, safeBottom);
      const y = visTop + Math.max(0, visBot - visTop) * vFrac;
      // Prefer right outer gutter; if zoomed wide, use left gutter; if full-bleed, tuck neatly inside right edge
      const rightGutter = safeRight - pr.right;
      const leftGutter = pr.left - safeLeft;
      const x =
        rightGutter >= 24 ? pr.right + 20 :
        leftGutter >= 24 ? pr.left - 20 :
        safeRight - 8;
      return finalize(x, y, `PDF margin${posLabel ? ` · ${posLabel}` : ''}`);
    }
    return finalize(safeRight - 10, safeTop + (safeBottom - safeTop) * vFrac, 'PDF');
  }

  // --- 2. EPUB ---
  if (fmt === 'epub') {
    const iframes = collectEpubIframes(host);
    // Priority 1: search-hit inside accessible iframe
    for (const iframe of iframes) {
      const ir = iframe.getBoundingClientRect();
      if (ir.width <= 0 || ir.height <= 0 || ir.right < pane.left || ir.left > pane.right) continue;
      try {
        const hit = iframe.contentDocument?.querySelector<HTMLElement>('mark.search-hit');
        if (hit) {
          const hr = hit.getBoundingClientRect();
          const vx = ir.left + hr.right + 22;
          const vy = ir.top + hr.top + hr.height / 2;
          return finalize(Math.min(vx, ir.right + 18), vy, `EPUB highlight${posLabel ? ` · ${posLabel}` : ''}`);
        }
      } catch {
        // Cross-origin frame (shouldn't happen for sanitized EPUBs); fall through cleanly
      }
    }
    // Priority 2: visible EPUB iframe reading margin
    const visibleFrame = iframes.find(f => {
      const r = f.getBoundingClientRect();
      return r.width > 40 && r.height > 40 && r.right > pane.left && r.left < pane.right;
    });
    const refRect = visibleFrame?.getBoundingClientRect() ?? pane;
    const visTop = Math.max(refRect.top, safeTop);
    const visBot = Math.min(refRect.bottom, safeBottom);
    const y = visTop + Math.max(0, visBot - visTop) * vFrac;
    const x = refRect.right + 18 <= safeRight ? refRect.right + 16 : safeRight - 8;
    return finalize(x, y, `EPUB margin${posLabel ? ` · ${posLabel}` : ''}`);
  }

  // --- 3. IMAGE ---
  if (IMAGE_FORMATS.has(fmt)) {
    const img = host.querySelector<HTMLElement>('.image-frame img, .image-frame svg, .image-frame');
    if (img) {
      const ir = img.getBoundingClientRect();
      const visL = Math.max(ir.left, safeLeft);
      const visR = Math.min(ir.right, safeRight);
      const visT = Math.max(ir.top, safeTop);
      const visB = Math.min(ir.bottom, safeBottom);
      // Perch cleanly on outer corners of the image frame, never blocking center subject
      const corners = [
        { x: ir.right + 18 <= safeRight ? ir.right + 16 : visR - 14, y: visT + 18, name: 'top-right' },
        { x: ir.right + 18 <= safeRight ? ir.right + 16 : visR - 14, y: visB - 18, name: 'bottom-right' },
        { x: ir.left - 18 >= safeLeft ? ir.left - 16 : visL + 14, y: visT + 18, name: 'top-left' },
        { x: ir.left - 18 >= safeLeft ? ir.left - 16 : visL + 14, y: visB - 18, name: 'bottom-left' },
      ];
      const c = corners[stopIdx % corners.length];
      return finalize(c.x, c.y, `Image ${c.name}`);
    }
    return finalize(safeRight - 14, safeTop + 20, 'Image');
  }

  // --- 4. MARKDOWN / TEXT ---
  const hit = host.querySelector<HTMLElement>('mark.search-hit');
  if (hit) {
    const hr = hit.getBoundingClientRect();
    if (hr.bottom >= pane.top && hr.top <= pane.bottom) {
      const col = host.querySelector<HTMLElement>('.reader-text-content');
      const cr = col?.getBoundingClientRect();
      const x = cr && cr.right + 20 <= safeRight ? cr.right + 18 : hr.right + 20;
      return finalize(x, hr.top + hr.height / 2, `${fmt.toUpperCase()} highlight`);
    }
  }
  const col = host.querySelector<HTMLElement>('.reader-text-content');
  const cr = col?.getBoundingClientRect();
  const x = cr && cr.right + 22 <= safeRight ? cr.right + 18 : safeRight - 10;
  const y = safeTop + (safeBottom - safeTop) * vFrac;
  return finalize(x, y, `${fmt.toUpperCase()} gutter`);
}

export function mountAgentPresencePreview(
  workspace: HTMLElement,
  feed: PreviewFeed,
  surface: ActiveSurfaceInfo,
): () => void {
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
  let flyerAgentName = '';
  let flyerPos = { x: 0, y: 0 };
  let landedStopIdx = 0;
  let landed = false;
  let flightRaf: number | null = null;
  let trackRaf: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let demoTimer: ReturnType<typeof setInterval> | null = null;
  let targetIdx = 0;

  const cancelFlight = () => {
    if (flightRaf !== null) { cancelAnimationFrame(flightRaf); flightRaf = null; }
    if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null; }
  };

  const applyFlyerPosition = (x: number, y: number, labelLeft: boolean) => {
    flyerPos = { x, y };
    flyer.style.transform = `translate3d(${(x - 15).toFixed(1)}px, ${(y - 15).toFixed(1)}px, 0)`;
    flyer.classList.toggle('is-label-left', labelLeft);
  };

  // Re-anchor smoothly while the user scrolls, pans, or zooms a PDF / EPUB / Image / MD document
  const syncLandedPosition = () => {
    if (!landed || flyer.hidden || flightRaf !== null) return;
    if (trackRaf !== null) return;
    trackRaf = requestAnimationFrame(() => {
      trackRaf = null;
      if (!landed || flyer.hidden || flightRaf !== null) return;
      const anchor = resolveDocumentAnchor(surface, landedStopIdx);
      applyFlyerPosition(anchor.x, anchor.y, anchor.labelLeft);
      flyerLabel.textContent = `${flyerAgentName} · ${anchor.badge}`;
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
    actionNote?: string,
  ) => {
    cancelFlight();
    landed = false;
    const key = `${agent.kind}:${agent.name}`;
    const stopIdx = targetIdx++;
    landedStopIdx = stopIdx;

    const dest = resolveDocumentAnchor(surface, stopIdx);
    const from =
      mode === 'glide' && !flyer.hidden && flyerKind === key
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
    flyerKind = key;
    flyerAgentName = agent.name;
    flyerLabel.textContent = `${agent.name} · ${actionNote ? `${actionNote} · ` : ''}${dest.badge}`;
    flyerLabel.classList.remove('is-shown');
    flyer.replaceChildren(flyerIcon, flyerLabel);
    flyer.hidden = false;
    flyer.classList.toggle('is-label-left', dest.labelLeft);

    const durMs = mode === 'arrive' ? 820 : 620;
    const arcLift = Math.min(72, Math.max(24, Math.hypot(dx, dy) * 0.15));
    const start = performance.now();

    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / durMs);
      const p = mode === 'arrive' ? easeOutCubic(raw) : easeInOutCubic(raw);
      const x = from.x + dx * p;
      const y = from.y + dy * p - Math.sin(p * Math.PI) * arcLift;
      applyFlyerPosition(x, y, dest.labelLeft);

      if (raw < 1) {
        flightRaf = requestAnimationFrame(step);
      } else {
        flightRaf = null;
        landed = true;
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
    btn.title = `${agent.name} — click to fly & anchor on active document`;
    const icon = agentIcon(agent, { size: 20, state: initialState });
    btn.append(icon);
    btn.onclick = () => {
      stopDemo();
      highlightActive(key);
      icon.setState('acting');
      flyAgent(agent, flyerKind === key && !flyer.hidden ? 'glide' : 'arrive');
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
    flyAgent(pick, 'arrive');
  });

  addCtrl('Glide', () => {
    stopDemo();
    const cast = [...slots.values()];
    const pick = flyerKind ? slots.get(flyerKind) ?? cast[0] : cast[0];
    highlightActive(`${pick.kind}:${pick.name}`);
    pick.icon.setState('acting');
    flyAgent(pick, 'glide');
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
    if (demoTimer !== null) { stopDemo(); return; }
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
      flyAgent(cur, stepIdx % 2 === 1 && flyerKind === key ? 'glide' : 'arrive');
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
    // Delay slightly so newly rendered PDF/EPUB search highlights are in the DOM before we measure them
    setTimeout(() => {
      flyAgent(action.agent, flyerKind === key && !flyer.hidden ? 'glide' : 'arrive', action.method);
    }, 80);
  });
  syncFromFeed(feed.agents());

  return () => {
    stopDemo();
    cancelFlight();
    if (trackRaf !== null) cancelAnimationFrame(trackRaf);
    workspace.removeEventListener('scroll', syncLandedPosition, true);
    window.removeEventListener('resize', syncLandedPosition);
    unsubAgents();
    unsubActions();
    flyerIcon?.destroy();
    for (const s of slots.values()) s.icon.destroy();
    dock.remove();
    flyer.remove();
  };
}
