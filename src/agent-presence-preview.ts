// Live movement & visual-indication preview for preview/marker-kit-full:
// - 20 px right-edge agent dock (30 px pitch)
// - Format-aware 30 px flying/gliding agent marker anchored to real PDF / EPUB / Image / MD regions
// - Live 3-way visual indication switcher:
//     1. 'bracket' — Editorial Margin Bracket + dashed hairline tether + ← Back
//     2. 'dither'  — Pixel-Art Corner Reticle + subtle 2×2 Bayer wash + ← Back
//     3. 'halo'    — Brief Focus Halo pulse that settles to a quiet hairline + ← Back
import { agentIcon, toneOf, type AgentIconElement, type IconState } from './agent-appearance';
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

type IndicatorStyle = 'bracket' | 'dither' | 'halo';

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

interface BoxRect { left: number; top: number; width: number; height: number }

interface ResolvedAnchor {
  /** Center coordinate where the 30 px agent icon lands. */
  x: number;
  y: number;
  /** The document passage / region the agent is pointing at. */
  target: BoxRect;
  /** Which side of `target` the icon landed on. */
  side: 'right' | 'left';
  badge: string;
  labelLeft: boolean;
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
    pushFrom(fv.shadowRoot);
    const paginator = fv.shadowRoot?.querySelector('foliate-paginator, foliate-fxl');
    pushFrom(paginator?.shadowRoot);
  }
  return out;
}

function resolveDocumentAnchor(surface: ActiveSurfaceInfo, stopIdx: number): ResolvedAnchor {
  const host = surface.host();
  const fmt = surface.format();
  const posLabel = surface.positionLabel();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!host || !fmt) {
    const stops = [
      { x: Math.max(180, vw * 0.72), y: Math.max(125, vh * 0.26) },
      { x: Math.max(180, vw * 0.34), y: Math.max(160, vh * 0.46) },
      { x: Math.max(180, vw * 0.68), y: Math.max(190, vh * 0.66) },
    ];
    const p = stops[stopIdx % stops.length];
    return {
      x: p.x,
      y: p.y,
      target: { left: p.x - 170, top: p.y - 26, width: 140, height: 52 },
      side: 'right',
      badge: 'Home',
      labelLeft: p.x > vw - 250,
    };
  }

  const pane = host.getBoundingClientRect();
  const safeLeft = Math.max(28, pane.left + 28);
  const safeRight = Math.min(pane.right - 28, vw - 96);
  const safeTop = Math.max(62, pane.top + 34);
  const safeBottom = Math.min(pane.bottom - 38, vh - 46);

  const finalize = (x: number, y: number, target: BoxRect, badge: string): ResolvedAnchor => {
    const cx = clamp(x, safeLeft, Math.max(safeLeft, safeRight));
    const cy = clamp(y, safeTop, Math.max(safeTop, safeBottom));
    const targetCx = target.left + target.width / 2;
    const side: 'right' | 'left' = cx >= targetCx ? 'right' : 'left';
    return { x: cx, y: cy, target, side, badge, labelLeft: cx > vw - 260 };
  };

  const vFracs = [0.24, 0.50, 0.74];
  const vFrac = vFracs[stopIdx % vFracs.length];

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
      return finalize(gutterX, hr.top + hr.height / 2, target, `PDF match${posLabel ? ` · ${posLabel}` : ''}`);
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
      const visTop = Math.max(pr.top + 28, safeTop);
      const visBot = Math.min(pr.bottom - 28, safeBottom);
      const y = visTop + Math.max(0, visBot - visTop) * vFrac;
      const insetX = Math.min(42, pr.width * 0.08);
      const tLeft = Math.max(safeLeft + 8, pr.left + insetX);
      const tRight = Math.min(safeRight - 28, pr.right - insetX);
      const bandH = Math.min(78, Math.max(44, (visBot - visTop) * 0.16));
      const target: BoxRect = {
        left: tLeft,
        top: clamp(y - bandH / 2, safeTop, Math.max(safeTop, safeBottom - bandH)),
        width: Math.max(80, tRight - tLeft),
        height: bandH,
      };
      const rightGutter = safeRight - pr.right;
      const leftGutter = pr.left - safeLeft;
      const x =
        rightGutter >= 26 ? pr.right + 22 :
        leftGutter >= 26 ? pr.left - 22 :
        safeRight - 8;
      return finalize(x, target.top + target.height / 2, target, posLabel ? `PDF · ${posLabel}` : 'PDF');
    }
    const y = safeTop + (safeBottom - safeTop) * vFrac;
    return finalize(safeRight - 10, y, { left: safeLeft + 24, top: y - 28, width: Math.max(100, safeRight - safeLeft - 64), height: 56 }, 'PDF');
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
          return finalize(Math.min(ir.right + 20, target.left + target.width + 28), target.top + target.height / 2, target, `EPUB match${posLabel ? ` · ${posLabel}` : ''}`);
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
    const visTop = Math.max(refRect.top + 24, safeTop);
    const visBot = Math.min(refRect.bottom - 24, safeBottom);
    const y = visTop + Math.max(0, visBot - visTop) * vFrac;
    const target: BoxRect = {
      left: Math.max(safeLeft + 12, refRect.left + 28),
      top: y - 30,
      width: Math.max(90, Math.min(safeRight - 36, refRect.right - 28) - Math.max(safeLeft + 12, refRect.left + 28)),
      height: 60,
    };
    const x = refRect.right + 20 <= safeRight ? refRect.right + 18 : safeRight - 8;
    return finalize(x, y, target, posLabel ? `EPUB · ${posLabel}` : 'EPUB');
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
      const rw = Math.max(64, (visR - visL) * 0.36);
      const rh = Math.max(54, (visB - visT) * 0.34);
      const regions = [
        { target: { left: visR - rw - 16, top: visT + 16, width: rw, height: rh }, x: ir.right + 22 <= safeRight ? ir.right + 20 : visR - 14, y: visT + 16 + rh * 0.35, name: 'top-right' },
        { target: { left: visR - rw - 16, top: visB - rh - 16, width: rw, height: rh }, x: ir.right + 22 <= safeRight ? ir.right + 20 : visR - 14, y: visB - 16 - rh * 0.35, name: 'bottom-right' },
        { target: { left: visL + 16, top: visT + 16, width: rw, height: rh }, x: ir.left - 22 >= safeLeft ? ir.left - 20 : visL + 14, y: visT + 16 + rh * 0.35, name: 'top-left' },
        { target: { left: visL + 16, top: visB - rh - 16, width: rw, height: rh }, x: ir.left - 22 >= safeLeft ? ir.left - 20 : visL + 14, y: visB - 16 - rh * 0.35, name: 'bottom-left' },
      ];
      const r = regions[stopIdx % regions.length];
      return finalize(r.x, r.y, r.target, `Image · ${r.name}`);
    }
    return finalize(safeRight - 14, safeTop + 36, { left: safeLeft + 40, top: safeTop + 16, width: 140, height: 90 }, 'Image');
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
      return finalize(x, hr.top + hr.height / 2, target, `${fmt.toUpperCase()} match`);
    }
  }
  const col = host.querySelector<HTMLElement>('.reader-text-content');
  const cr = col?.getBoundingClientRect();
  const blocks = col ? Array.from(col.querySelectorAll<HTMLElement>('p, h1, h2, h3, li, blockquote, pre')).filter(el => {
    const r = el.getBoundingClientRect();
    return r.height >= 16 && r.bottom >= safeTop && r.top <= safeBottom;
  }) : [];
  const chosen = blocks.length > 0 ? blocks[Math.min(blocks.length - 1, Math.floor(blocks.length * vFrac))] : undefined;
  const br = chosen?.getBoundingClientRect();
  const y = br ? br.top + Math.min(br.height / 2, 32) : safeTop + (safeBottom - safeTop) * vFrac;
  const target: BoxRect = br
    ? { left: br.left - 4, top: Math.max(safeTop, br.top - 2), width: br.width + 8, height: Math.min(br.height + 4, 110) }
    : { left: (cr?.left ?? safeLeft + 24), top: y - 24, width: (cr?.width ?? Math.max(120, safeRight - safeLeft - 60)), height: 48 };
  const x = cr && cr.right + 26 <= safeRight ? cr.right + 22 : safeRight - 10;
  return finalize(x, y, target, `${fmt.toUpperCase()}`);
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

  const styleControls = document.createElement('div');
  styleControls.className = 'agent-preview-styles';

  // 2. Document indicator overlay (target bracket / dither reticle / focus halo + leader tether)
  const indicator = document.createElement('div');
  indicator.className = 'agent-indicator-layer';
  indicator.dataset.style = 'bracket';
  indicator.hidden = true;

  const targetBox = document.createElement('div');
  targetBox.className = 'agent-target-box';
  targetBox.innerHTML = '<i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>';

  const tether = document.createElement('div');
  tether.className = 'agent-tether';

  indicator.append(targetBox, tether);

  // 3. Flying / gliding 30 px agent carrier + compact pill with ← Back
  const flyer = document.createElement('div');
  flyer.className = 'agent-flyer';
  flyer.hidden = true;

  const flyerCard = document.createElement('div');
  flyerCard.className = 'agent-flyer-card';
  const flyerText = document.createElement('span');
  flyerText.className = 'agent-flyer-text';
  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'agent-flyer-back';
  backBtn.textContent = '← Back';
  flyerCard.append(flyerText, backBtn);

  const slots = new Map<string, { icon: AgentIconElement; btn: HTMLButtonElement; kind: string; name: string }>();
  let indicatorStyle: IndicatorStyle = 'bracket';
  let flyerIcon: AgentIconElement | null = null;
  let flyerKey = '';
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

  const renderIndicator = (anchor: ResolvedAnchor, pulseFresh: boolean) => {
    const tone = toneOf(flyerKind);
    indicator.dataset.agent = tone;
    indicator.dataset.style = indicatorStyle;
    indicator.dataset.side = anchor.side;
    flyer.dataset.agent = tone;

    const { left, top, width, height } = anchor.target;
    targetBox.style.left = `${left.toFixed(1)}px`;
    targetBox.style.top = `${top.toFixed(1)}px`;
    targetBox.style.width = `${width.toFixed(1)}px`;
    targetBox.style.height = `${height.toFixed(1)}px`;

    // Horizontal tether from target edge to icon edge
    const edgeX = anchor.side === 'right' ? left + width : left;
    const iconEdgeX = anchor.side === 'right' ? anchor.x - 18 : anchor.x + 18;
    const tLeft = Math.min(edgeX, iconEdgeX);
    const tWidth = Math.max(0, Math.abs(iconEdgeX - edgeX));
    tether.style.left = `${tLeft.toFixed(1)}px`;
    tether.style.top = `${anchor.y.toFixed(1)}px`;
    tether.style.width = `${tWidth.toFixed(1)}px`;
    tether.hidden = tWidth < 4;

    indicator.hidden = false;
    if (pulseFresh) {
      indicator.classList.remove('is-active');
      void indicator.offsetWidth;
      indicator.classList.add('is-active');
    } else {
      indicator.classList.add('is-active');
    }
  };

  const dismissToDock = () => {
    stopDemo();
    cancelFlight();
    landed = false;
    indicator.classList.remove('is-active');
    indicator.hidden = true;
    flyerCard.classList.remove('is-shown');
    if (flyer.hidden || !flyerKey) return;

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
      applyFlyerPosition(from.x + dx * p, from.y + dy * p - Math.sin(p * Math.PI) * 24, false);
      if (raw < 1) {
        flightRaf = requestAnimationFrame(step);
      } else {
        flightRaf = null;
        flyer.hidden = true;
        flyerIcon?.destroy();
        flyerIcon = null;
        highlightActive(undefined);
      }
    };
    flightRaf = requestAnimationFrame(step);
  };
  backBtn.onclick = dismissToDock;

  const syncLandedPosition = () => {
    if (!landed || flyer.hidden || flightRaf !== null) return;
    if (trackRaf !== null) return;
    trackRaf = requestAnimationFrame(() => {
      trackRaf = null;
      if (!landed || flyer.hidden || flightRaf !== null) return;
      const anchor = resolveDocumentAnchor(surface, landedStopIdx);
      applyFlyerPosition(anchor.x, anchor.y, anchor.labelLeft);
      renderIndicator(anchor, false);
      flyerText.textContent = `${flyerAgentName} · ${anchor.badge}`;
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
    indicator.classList.remove('is-active');
    indicator.hidden = true;

    const key = `${agent.kind}:${agent.name}`;
    const stopIdx = targetIdx++;
    landedStopIdx = stopIdx;

    const dest = resolveDocumentAnchor(surface, stopIdx);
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
    flyerText.textContent = `${agent.name} · ${actionNote ? `${actionNote} · ` : ''}${dest.badge}`;
    flyerCard.classList.remove('is-shown');
    flyer.replaceChildren(flyerIcon, flyerCard);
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
        renderIndicator(dest, true);
        flyerCard.classList.add('is-shown');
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
    btn.title = `${agent.name} — click to fly & indicate on active document`;
    const icon = agentIcon(agent, { size: 20, state: initialState });
    btn.append(icon);
    btn.onclick = () => {
      stopDemo();
      highlightActive(key);
      icon.setState('acting');
      flyAgent(agent, flyerKey === key && !flyer.hidden ? 'glide' : 'arrive');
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
    const pick = flyerKey ? slots.get(flyerKey) ?? cast[0] : cast[0];
    highlightActive(`${pick.kind}:${pick.name}`);
    pick.icon.setState('acting');
    flyAgent(pick, 'glide');
  });

  addCtrl('Act', () => {
    stopDemo();
    for (const s of slots.values()) s.icon.setState('acting');
    flyerIcon?.setState('acting');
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
      flyAgent(cur, stepIdx % 2 === 1 && flyerKey === key ? 'glide' : 'arrive');
      stepIdx++;
    };
    tick();
    demoTimer = setInterval(tick, 2800);
  }, 'is-accent');

  // 3-way visual indication style switcher
  const styleButtons: [IndicatorStyle, string, string][] = [
    ['bracket', 'Brk', 'Editorial Margin Bracket + dashed tether'],
    ['dither', 'Dith', 'Pixel-Art Corner Reticle + Bayer wash'],
    ['halo', 'Halo', 'Brief Focus Halo pulse -> quiet hairline'],
  ];
  const styleEls = new Map<IndicatorStyle, HTMLButtonElement>();
  const setStyle = (next: IndicatorStyle) => {
    indicatorStyle = next;
    for (const [k, el] of styleEls) el.classList.toggle('is-on', k === next);
    if (landed && !flyer.hidden) {
      const anchor = resolveDocumentAnchor(surface, landedStopIdx);
      renderIndicator(anchor, true);
    }
  };
  for (const [id, short, tip] of styleButtons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = short;
    b.title = tip;
    b.onclick = () => setStyle(id);
    styleControls.append(b);
    styleEls.set(id, b);
  }
  setStyle('bracket');

  dock.append(listEl, controls, styleControls);
  workspace.append(indicator, dock, flyer);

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
    setTimeout(() => {
      flyAgent(action.agent, flyerKey === key && !flyer.hidden ? 'glide' : 'arrive', action.method);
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
    indicator.remove();
    dock.remove();
    flyer.remove();
  };
}
