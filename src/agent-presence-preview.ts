// Connected-agent presence overlay:
// - Right-edge 20 px agent dock (40 px pitch: 30 px button + 10 px gap), mounted only when Agent control is on
// - Deterministic 30 px floating agent marker beside the shown passage, search hit, or normalized OCR/DOM box
// - Focus Halo overlay (page-anchored % boxes on PDFs + pane-level tether) and smart-margin / edge-docked comment card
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

export interface PresencePreviewHandle {
  /** Lands the agent marker on an exact normalized 0..1 box `[x, y, w, h]` on the active document (with optional multi-box pins). */
  pointTo(spec: {
    kind: string;
    name: string;
    page?: number;
    box: [number, number, number, number];
    note?: string;
    add?: boolean;
    extraBoxes?: { page?: number; box: [number, number, number, number]; note?: string }[];
    onBack?: () => void;
  }): void;
  /** Clears all active point highlights and returns the icon to the dock. */
  clearPoint(): void;
  destroy(): void;
}

const IMAGE_FORMATS = new Set<string>(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg']);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const snapCell = (px: number) => Math.round(px / 2) * 2;
const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const motionDisabled = () => prefersReducedMotion() || !agentLooks().effects;

interface BoxRect { left: number; top: number; width: number; height: number }

type LabelPlacement = 'margin-right' | 'margin-left' | 'dock-bottom';

interface CommentPlacement {
  mode: LabelPlacement;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  maxWidth: number;
}

interface PinnedBoxSpec {
  page?: number;
  box: [number, number, number, number];
  note?: string;
}

interface ResolvedAnchor {
  /** Center coordinate where the 30 px agent icon lands. */
  x: number;
  y: number;
  /** Matched passage box when the agent highlighted a search hit or explicit box; null when landing beside the page/block top. */
  target: BoxRect | null;
  /** Which side of `target` the icon landed on. */
  side: 'right' | 'left';
  badge: string;
  comment: CommentPlacement;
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

/** Finds the rendered rect and optional `.pdf-page` element for `page` (exact match in two-page PDF spreads). */
function resolveSurfaceRect(surface: ActiveSurfaceInfo, page?: number): { pane: DOMRect; refRect: DOMRect; pageEl?: HTMLElement } {
  const host = surface.host();
  const fmt = surface.format();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pane = host?.getBoundingClientRect() ?? new DOMRect(0, 40, vw, vh - 80);
  let refRect = pane;
  let pageEl: HTMLElement | undefined;
  if (host && fmt === 'pdf') {
    const exact = page !== undefined ? host.querySelector<HTMLElement>(`.pdf-page[data-page="${page}"]`) : null;
    if (exact) {
      pageEl = exact;
      refRect = exact.getBoundingClientRect();
    } else if (page === undefined) {
      const pages = Array.from(host.querySelectorAll<HTMLElement>('.pdf-page'));
      let best: HTMLElement | undefined;
      let bestOv = -1;
      for (const pg of pages) {
        const r = pg.getBoundingClientRect();
        const ov = Math.max(0, Math.min(r.bottom, pane.bottom) - Math.max(r.top, pane.top));
        if (ov > bestOv) { bestOv = ov; best = pg; }
      }
      if (best) {
        pageEl = best;
        refRect = best.getBoundingClientRect();
      }
    }
  } else if (host && fmt && IMAGE_FORMATS.has(fmt)) {
    const img = host.querySelector<HTMLElement>('.image-frame img, .image-frame svg, .image-frame');
    if (img) refRect = img.getBoundingClientRect();
  } else if (host) {
    const col = host.querySelector<HTMLElement>('.reader-text-content');
    if (col) refRect = col.getBoundingClientRect();
  }
  return { pane, refRect, pageEl };
}

/** Smart margin / edge-docked placement so the comment card never covers document text. */
function resolveCommentPlacement(
  pane: DOMRect,
  refRect: DOMRect,
  anchorY: number,
  side: 'right' | 'left',
): CommentPlacement {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dockGuard = 64; // clear the right-edge agent dock
  const rightEdge = Math.min(pane.right, vw - dockGuard);
  const leftEdge = Math.max(12, pane.left + 12);
  const rightGutter = rightEdge - refRect.right;
  const leftGutter = refRect.left - leftEdge;
  const minMargin = 180;

  const clampedY = clamp(anchorY, Math.max(54, pane.top + 28), Math.min(vh - 54, pane.bottom - 54));
  const useRight = (side === 'right' && rightGutter >= minMargin) || (side === 'left' && leftGutter < minMargin && rightGutter >= minMargin);
  const useLeft = !useRight && leftGutter >= minMargin;

  if (useRight) {
    return {
      mode: 'margin-right',
      left: refRect.right + 14,
      top: clampedY,
      maxWidth: Math.min(200, Math.max(140, rightGutter - 22)),
    };
  }
  if (useLeft) {
    return {
      mode: 'margin-left',
      right: vw - (refRect.left - 14),
      top: clampedY,
      maxWidth: Math.min(200, Math.max(140, leftGutter - 22)),
    };
  }
  return {
    mode: 'dock-bottom',
    left: pane.left + pane.width / 2,
    bottom: Math.max(14, vh - pane.bottom + 14),
    maxWidth: Math.min(480, Math.max(200, pane.width - 36)),
  };
}

function resolveDocumentAnchor(surface: ActiveSurfaceInfo): ResolvedAnchor | null {
  const host = surface.host();
  const fmt = surface.format();
  if (!host || !fmt) return null;

  const posLabel = surface.positionLabel();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const { pane, refRect } = resolveSurfaceRect(surface);
  const safeLeft = Math.max(28, pane.left + 28);
  const safeRight = Math.min(pane.right - 28, vw - 96);
  const safeTop = Math.max(62, pane.top + 34);
  const safeBottom = Math.min(pane.bottom - 38, vh - 46);

  const finalize = (x: number, y: number, target: BoxRect | null, badge: string): ResolvedAnchor => {
    const cx = clamp(x, safeLeft, Math.max(safeLeft, safeRight));
    const cy = clamp(y, safeTop, Math.max(safeTop, safeBottom));
    const side: 'right' | 'left' = target ? (cx >= target.left + target.width / 2 ? 'right' : 'left') : 'right';
    const comment = resolveCommentPlacement(pane, refRect, cy, side);
    return { x: cx, y: cy, target, side, badge, comment };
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
    const frameRect = visibleFrame?.getBoundingClientRect() ?? pane;
    const x = frameRect.right + 20 <= safeRight ? frameRect.right + 18 : safeRight - 8;
    return finalize(x, Math.max(frameRect.top + 36, safeTop), null, posLabel ?? 'EPUB');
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

/** Resolves a normalized 0..1 box `[x, y, w, h]` onto the exact PDF page, image frame, or pane rect. */
function resolveNormalizedBoxAnchor(
  surface: ActiveSurfaceInfo,
  normBox: [number, number, number, number],
  note?: string,
  page?: number,
): ResolvedAnchor {
  const posLabel = surface.positionLabel();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const { pane, refRect } = resolveSurfaceRect(surface, page);
  const safeLeft = Math.max(28, pane.left + 28);
  const safeRight = Math.min(pane.right - 28, vw - 96);
  const safeTop = Math.max(62, pane.top + 34);
  const safeBottom = Math.min(pane.bottom - 38, vh - 46);

  const [nx, ny, nw, nh] = normBox.map(v => clamp(v, 0, 1)) as [number, number, number, number];
  const target: BoxRect = {
    left: refRect.left + nx * refRect.width,
    top: refRect.top + ny * refRect.height,
    width: Math.max(24, nw * refRect.width),
    height: Math.max(20, nh * refRect.height),
  };

  const rightCandidate = target.left + target.width + 24;
  const leftCandidate = target.left - 24;
  const x = rightCandidate <= safeRight
    ? rightCandidate
    : leftCandidate >= safeLeft
      ? leftCandidate
      : clamp(target.left + target.width + 16, safeLeft, Math.max(safeLeft, safeRight));
  const y = clamp(target.top + target.height / 2, safeTop, Math.max(safeTop, safeBottom));
  const side: 'right' | 'left' = x >= target.left + target.width / 2 ? 'right' : 'left';

  const comment = resolveCommentPlacement(pane, refRect, y, side);
  const badge = note ? note : (posLabel ?? 'Target');
  return { x, y, target, side, badge, comment };
}

export function mountAgentPresencePreview(
  workspace: HTMLElement,
  feed: PreviewFeed,
  surface: ActiveSurfaceInfo,
): PresencePreviewHandle {
  // 1. Right-edge 20 px agent dock (40 px pitch: 30 px item + 10 px gap)
  const dock = document.createElement('aside');
  dock.className = 'agent-preview-dock';
  dock.setAttribute('aria-label', 'Connected agents');

  const listEl = document.createElement('div');
  listEl.className = 'agent-preview-stack';

  // 2. Focus Halo document overlay (target box + leader tether + pinned boxes)
  const indicator = document.createElement('div');
  indicator.className = 'agent-indicator-layer';
  indicator.hidden = true;

  const targetBox = document.createElement('div');
  targetBox.className = 'agent-target-box';

  const tether = document.createElement('div');
  tether.className = 'agent-tether';

  const pinnedHost = document.createElement('div');
  pinnedHost.className = 'agent-pinned-host';

  indicator.append(pinnedHost, targetBox, tether);

  // 3. Floating 30 px agent carrier + detached smart-margin / edge-docked comment card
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
  let flyerIcon: AgentIconElement | null = null;
  let flyerKey = '';
  let flyerKind = '';
  let flyerAgentName = '';
  let flyerPos = { x: 0, y: 0 };
  let landedCustomBox: PinnedBoxSpec | null = null;
  let pinnedBoxes: PinnedBoxSpec[] = [];
  let pageOverlays: HTMLElement[] = [];
  let observedPageEl: HTMLElement | null = null;
  let pendingBackHandler: (() => void) | undefined;
  let landed = false;
  let flightRaf: number | null = null;
  let trackRaf: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let actionTimer: ReturnType<typeof setTimeout> | null = null;
  const lastActionAt = new Map<string, number>();

  const clearPageOverlays = () => {
    for (const el of pageOverlays) el.remove();
    pageOverlays = [];
  };

  const pageResizeObserver = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => { syncLandedPosition(); })
    : null;

  const observePage = (el: HTMLElement | undefined) => {
    if (observedPageEl === (el ?? null)) return;
    if (observedPageEl) pageResizeObserver?.unobserve(observedPageEl);
    observedPageEl = el ?? null;
    if (observedPageEl) pageResizeObserver?.observe(observedPageEl);
  };

  const indicatorScaleFor = (refWidth: number) => clamp(refWidth / 700, 0.78, 1.3).toFixed(3);

  const syncMotionFlag = () => {
    const off = motionDisabled();
    for (const el of [indicator, flyer, flyerCard, ...pageOverlays]) {
      if (off) el.dataset.motion = 'off';
      else delete el.dataset.motion;
    }
    return off;
  };

  const cancelFlight = () => {
    if (flightRaf !== null) { cancelAnimationFrame(flightRaf); flightRaf = null; }
    if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null; }
    if (actionTimer !== null) { clearTimeout(actionTimer); actionTimer = null; }
  };

  const applyFlyerPosition = (x: number, y: number, comment?: CommentPlacement) => {
    flyerPos = { x, y };
    flyer.style.transform = `translate3d(${snapCell(x - 15)}px, ${snapCell(y - 15)}px, 0)`;
    if (comment) {
      flyerCard.dataset.placement = comment.mode;
      flyerCard.style.maxWidth = `${Math.round(comment.maxWidth)}px`;
      flyerCard.style.left = comment.left !== undefined ? `${comment.left.toFixed(1)}px` : '';
      flyerCard.style.right = comment.right !== undefined ? `${comment.right.toFixed(1)}px` : '';
      flyerCard.style.top = comment.top !== undefined ? `${comment.top.toFixed(1)}px` : '';
      flyerCard.style.bottom = comment.bottom !== undefined ? `${comment.bottom.toFixed(1)}px` : '';
    }
  };

  const renderPageAnchoredBoxes = (tone: string, side: 'right' | 'left', pulseFresh: boolean, noMotion: boolean): boolean => {
    if (!landedCustomBox) {
      clearPageOverlays();
      observePage(undefined);
      return false;
    }
    const primary = resolveSurfaceRect(surface, landedCustomBox.page);
    if (!primary.pageEl) {
      clearPageOverlays();
      observePage(undefined);
      return false;
    }
    if (!pulseFresh && pageOverlays.length > 0 && pageOverlays.every(el => el.isConnected)) {
      for (const ov of pageOverlays) {
        ov.dataset.agent = tone;
        ov.dataset.side = side;
        if (noMotion) ov.dataset.motion = 'off';
        else delete ov.dataset.motion;
        const w = ov.parentElement?.getBoundingClientRect().width ?? primary.refRect.width;
        ov.style.setProperty('--indicator-scale', indicatorScaleFor(w));
      }
      return true;
    }
    observePage(primary.pageEl);
    clearPageOverlays();

    const byPage = new Map<HTMLElement, HTMLElement>();
    const getOverlay = (pageEl: HTMLElement, width: number) => {
      const existing = byPage.get(pageEl);
      if (existing) return existing;
      const ov = document.createElement('div');
      ov.className = 'agent-page-overlay';
      ov.dataset.agent = tone;
      ov.dataset.side = side;
      if (noMotion) ov.dataset.motion = 'off';
      ov.style.setProperty('--indicator-scale', indicatorScaleFor(width));
      pageEl.append(ov);
      pageOverlays.push(ov);
      byPage.set(pageEl, ov);
      return ov;
    };

    const placePercentBox = (el: HTMLElement, normBox: [number, number, number, number]) => {
      const [nx, ny, nw, nh] = normBox.map(v => clamp(v, 0, 1)) as [number, number, number, number];
      el.style.left = `${(nx * 100).toFixed(3)}%`;
      el.style.top = `${(ny * 100).toFixed(3)}%`;
      el.style.width = `${(nw * 100).toFixed(3)}%`;
      el.style.height = `${(nh * 100).toFixed(3)}%`;
    };

    pinnedBoxes.forEach((spec, idx) => {
      const surf = resolveSurfaceRect(surface, spec.page);
      if (!surf.pageEl) return;
      const ov = getOverlay(surf.pageEl, surf.refRect.width);
      const el = document.createElement('div');
      el.className = 'agent-pinned-box';
      placePercentBox(el, spec.box);
      const badge = document.createElement('span');
      badge.className = 'agent-box-num';
      badge.textContent = String(idx + 1);
      el.append(badge);
      ov.append(el);
    });

    const primaryOv = getOverlay(primary.pageEl, primary.refRect.width);
    const boxEl = document.createElement('div');
    boxEl.className = 'agent-target-box';
    placePercentBox(boxEl, landedCustomBox.box);
    if (pinnedBoxes.length > 0) {
      const badge = document.createElement('span');
      badge.className = 'agent-box-num';
      badge.textContent = String(pinnedBoxes.length + 1);
      boxEl.append(badge);
    }
    primaryOv.append(boxEl);

    for (const ov of pageOverlays) {
      if (pulseFresh && !noMotion) {
        ov.classList.remove('is-active', 'is-settled');
        void ov.offsetWidth;
        ov.classList.add('is-active');
      } else {
        ov.classList.add('is-active', 'is-settled');
      }
    }
    return true;
  };

  const renderPinnedBoxes = () => {
    if (!pinnedBoxes.length) {
      pinnedHost.replaceChildren();
      return;
    }
    const nodes = pinnedBoxes.map((spec, idx) => {
      const a = resolveNormalizedBoxAnchor(surface, spec.box, spec.note, spec.page);
      const el = document.createElement('div');
      el.className = 'agent-pinned-box';
      if (a.target) {
        el.style.left = `${a.target.left.toFixed(1)}px`;
        el.style.top = `${a.target.top.toFixed(1)}px`;
        el.style.width = `${a.target.width.toFixed(1)}px`;
        el.style.height = `${a.target.height.toFixed(1)}px`;
      }
      const badge = document.createElement('span');
      badge.className = 'agent-box-num';
      badge.textContent = String(idx + 1);
      el.append(badge);
      return el;
    });
    pinnedHost.replaceChildren(...nodes);
  };

  const renderIndicator = (anchor: ResolvedAnchor, pulseFresh: boolean) => {
    const tone = toneOf(flyerKind);
    const noMotion = syncMotionFlag();
    indicator.dataset.agent = tone;
    indicator.dataset.side = anchor.side;
    flyer.dataset.agent = tone;
    flyerCard.dataset.agent = tone;

    if (!anchor.target) {
      clearPageOverlays();
      observePage(undefined);
      pinnedHost.replaceChildren();
      targetBox.hidden = true;
      tether.hidden = true;
      indicator.classList.remove('is-active');
      indicator.hidden = true;
      return;
    }

    const anchoredToPage = renderPageAnchoredBoxes(tone, anchor.side, pulseFresh, noMotion);
    const { left, top, width, height } = anchor.target;
    if (anchoredToPage) {
      targetBox.hidden = true;
      pinnedHost.replaceChildren();
    } else {
      targetBox.hidden = false;
      targetBox.style.left = `${left.toFixed(1)}px`;
      targetBox.style.top = `${top.toFixed(1)}px`;
      targetBox.style.width = `${width.toFixed(1)}px`;
      targetBox.style.height = `${height.toFixed(1)}px`;
      renderPinnedBoxes();
    }

    let offscreen = false;
    if (landedCustomBox && surface.format() === 'pdf') {
      const surf = resolveSurfaceRect(surface, landedCustomBox.page);
      if (!surf.pageEl) {
        offscreen = true;
      } else {
        const visibleY = top + height > surf.pane.top + 8 && top < surf.pane.bottom - 8;
        const visibleX = left + width > surf.pane.left + 8 && left < surf.pane.right - 8;
        offscreen = !(visibleY && visibleX);
      }
    }
    flyer.classList.toggle('is-offscreen', offscreen);
    flyerCard.classList.toggle('is-offscreen', offscreen);

    const edgeX = anchor.side === 'right' ? left + width : left;
    const iconEdgeX = anchor.side === 'right' ? anchor.x - 18 : anchor.x + 18;
    const tLeft = Math.min(edgeX, iconEdgeX);
    const tWidth = Math.max(0, Math.abs(iconEdgeX - edgeX));
    tether.style.left = `${tLeft.toFixed(1)}px`;
    tether.style.top = `${anchor.y.toFixed(1)}px`;
    tether.style.width = `${tWidth.toFixed(1)}px`;
    tether.hidden = offscreen || tWidth < 4;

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
    landedCustomBox = null;
    pinnedBoxes = [];
    clearPageOverlays();
    observePage(undefined);
    pinnedHost.replaceChildren();
    flyer.classList.remove('is-flying', 'is-offscreen');
    const onBack = pendingBackHandler;
    pendingBackHandler = undefined;
    onBack?.();
    indicator.classList.remove('is-active');
    indicator.hidden = true;
    flyerCard.classList.remove('is-shown', 'is-offscreen');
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
  backBtn.onclick = dismissToDock;

  const currentLandedAnchor = (): ResolvedAnchor | null => {
    if (landedCustomBox) return resolveNormalizedBoxAnchor(surface, landedCustomBox.box, landedCustomBox.note, landedCustomBox.page);
    return resolveDocumentAnchor(surface);
  };

  const syncLandedPosition = () => {
    if (!landed || flyer.hidden || flightRaf !== null) return;
    if (trackRaf !== null) return;
    trackRaf = requestAnimationFrame(() => {
      trackRaf = null;
      if (!landed || flyer.hidden || flightRaf !== null) return;
      const anchor = currentLandedAnchor();
      if (!anchor) return;
      applyFlyerPosition(anchor.x, anchor.y, anchor.comment);
      renderIndicator(anchor, false);
      flyerText.textContent = `${flyerAgentName} · ${anchor.badge}`;
    });
  };
  workspace.addEventListener('scroll', syncLandedPosition, true);
  window.addEventListener('resize', syncLandedPosition);

  const isOwnNode = (node: Node | null): boolean => {
    const el = node instanceof Element ? node : node?.parentElement;
    return Boolean(el?.closest('.agent-flyer, .agent-flyer-card, .agent-indicator-layer, .agent-preview-dock, .agent-page-overlay'));
  };
  const domObserver = new MutationObserver(records => {
    if (!landed || flyer.hidden || flightRaf !== null) return;
    const external = records.some(rec => {
      if (isOwnNode(rec.target)) return false;
      if (rec.type === 'childList') {
        const nodes = [...Array.from(rec.addedNodes), ...Array.from(rec.removedNodes)];
        if (nodes.length > 0 && nodes.every(n => isOwnNode(n))) return false;
      }
      return true;
    });
    if (external) syncLandedPosition();
  });
  domObserver.observe(workspace, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style'],
  });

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
    custom?: { page?: number; box: [number, number, number, number]; note?: string; add?: boolean; extraBoxes?: PinnedBoxSpec[]; onBack?: () => void },
  ) => {
    if (custom) {
      const surf = resolveSurfaceRect(surface, custom.page);
      const host = surface.host();
      if (host && surf.refRect.height > 0 && host.scrollHeight > host.clientHeight + 4) {
        const [, ny, , nh] = custom.box.map(v => clamp(v, 0, 1));
        const boxTop = surf.refRect.top + ny * surf.refRect.height;
        const boxBot = boxTop + nh * surf.refRect.height;
        const pad = 48;
        if (boxTop < surf.pane.top + pad || boxBot > surf.pane.bottom - pad) {
          const boxCenterY = (boxTop + boxBot) / 2;
          const paneCenterY = surf.pane.top + surf.pane.height / 2;
          const deltaY = boxCenterY - paneCenterY;
          host.scrollTop = Math.max(0, Math.min(host.scrollHeight - host.clientHeight, host.scrollTop + deltaY));
        }
      }
    }

    const dest = custom
      ? resolveNormalizedBoxAnchor(surface, custom.box, custom.note, custom.page)
      : resolveDocumentAnchor(surface);
    if (!dest) return;

    cancelFlight();
    landed = false;
    indicator.classList.remove('is-active');
    indicator.hidden = true;

    const key = `${agent.kind}:${agent.name}`;
    if (custom?.add && landedCustomBox) {
      pinnedBoxes.push(landedCustomBox);
    } else if (!custom?.add) {
      pinnedBoxes = [];
    }
    if (custom?.extraBoxes?.length) {
      pinnedBoxes.push(...custom.extraBoxes);
    }
    landedCustomBox = custom ? { page: custom.page, box: custom.box, note: custom.note } : null;
    pendingBackHandler = custom?.onBack;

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
    flyerCard.dataset.agent = toneOf(agent.kind);
    flyerText.textContent = `${agent.name} · ${actionNote ? `${actionNote} · ` : ''}${dest.badge}`;
    flyerCard.classList.remove('is-shown', 'is-offscreen');
    flyer.classList.remove('is-offscreen');
    flyer.classList.add('is-flying');
    flyer.replaceChildren(flyerIcon);
    flyer.hidden = false;

    const noMotion = syncMotionFlag();
    const finishLand = () => {
      flightRaf = null;
      landed = true;
      flyer.classList.remove('is-flying');
      applyFlyerPosition(dest.x, dest.y, dest.comment);
      renderIndicator(dest, false);
      flyerCard.classList.add('is-shown');
      flyerIcon?.setState('acting');
      settleTimer = setTimeout(() => {
        flyerIcon?.setState('listening');
      }, 700);
    };

    if (noMotion) {
      finishLand();
      return;
    }

    applyFlyerPosition(from.x, from.y, dest.comment);
    renderIndicator(dest, true);

    const durMs = mode === 'arrive' ? 320 : 240;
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
  workspace.append(indicator, dock, flyer, flyerCard);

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

    if (actionTimer !== null && now - (lastActionAt.get(key) ?? 0) < 300) return;
    lastActionAt.set(key, now);

    const slot = ensureSlot(action.agent, 'arriving');
    highlightActive(key);
    slot.icon.setState('acting');
    if (actionTimer !== null) clearTimeout(actionTimer);
    actionTimer = setTimeout(() => {
      actionTimer = null;
      flyAgent(action.agent, flyerKey === key && !flyer.hidden ? 'glide' : 'arrive', action.method);
    }, 80);
  });
  syncFromFeed(feed.agents());

  return {
    pointTo({ kind, name, page, box, note, add, extraBoxes, onBack }) {
      const slot = ensureSlot({ kind, name }, 'arriving');
      const key = `${kind}:${name}`;
      highlightActive(key);
      slot.icon.setState('acting');
      flyAgent({ kind, name }, flyerKey === key && !flyer.hidden ? 'glide' : 'arrive', undefined, { page, box, note, add, extraBoxes, onBack });
    },
    clearPoint() {
      dismissToDock();
    },
    destroy() {
      cancelFlight();
      clearPageOverlays();
      pageResizeObserver?.disconnect();
      domObserver.disconnect();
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
      flyerCard.remove();
    },
  };
}
