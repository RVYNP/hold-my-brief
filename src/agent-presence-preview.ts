// Live movement & visual-indication preview for preview/marker-kit-full:
// - 20 px right-edge agent dock (30 px pitch)
// - Format-aware 30 px flying/gliding agent marker anchored to real PDF / EPUB / Image / MD regions
// - Live 3-way visual indication switcher:
//     1. 'bracket' — Editorial Margin Bracket + dashed hairline tether + ← Back
//     2. 'dither'  — Pixel-Art Corner Reticle + subtle 2×2 Bayer wash + ← Back
//     3. 'halo'    — Brief Focus Halo pulse that settles to a quiet hairline + ← Back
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

type IndicatorStyle = 'bracket' | 'dither' | 'halo';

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

export interface PresencePreviewHandle {
  /** Flies an agent marker directly to a normalized 0..1 box `[x, y, w, h]` on the active PDF page or image. */
  pointTo(opts: {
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

type LabelPlacement = 'margin-right' | 'margin-left' | 'dock-bottom';

interface CommentPlacement {
  mode: LabelPlacement;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  maxWidth: number;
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
  // Compact window or two-page spread: dock cleanly along the bottom edge of the pane.
  return {
    mode: 'dock-bottom',
    left: pane.left + pane.width / 2,
    bottom: Math.max(14, vh - pane.bottom + 14),
    maxWidth: Math.min(480, Math.max(200, pane.width - 36)),
  };
}

interface PinnedBoxSpec {
  page?: number;
  box: [number, number, number, number];
  note?: string;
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

/** Resolves a normalized 0..1 box `[x, y, w, h]` onto the exact PDF page, image frame, or pane rect, placing the pill outside the box. */
function resolveNormalizedBoxAnchor(
  surface: ActiveSurfaceInfo,
  normBox: [number, number, number, number],
  note?: string,
  page?: number,
): ResolvedAnchor & { labelPlace: LabelPlacement; comment: CommentPlacement } {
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

  // Place the 30 px icon cleanly just outside the box's right or left edge so it never covers text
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
  return { x, y, target, side, badge, labelLeft: comment.mode === 'margin-left', labelPlace: comment.mode, comment };
}

export function mountAgentPresencePreview(
  workspace: HTMLElement,
  feed: PreviewFeed,
  surface: ActiveSurfaceInfo,
): PresencePreviewHandle {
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

  const pinnedHost = document.createElement('div');
  pinnedHost.className = 'agent-pinned-host';

  indicator.append(pinnedHost, targetBox, tether);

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
  const indicatorStyle: IndicatorStyle = 'halo';
  let flyerIcon: AgentIconElement | null = null;
  let flyerKey = '';
  let flyerKind = '';
  let flyerAgentName = '';
  let flyerPos = { x: 0, y: 0 };
  let landedStopIdx = 0;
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
  let targetIdx = 0;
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

  const renderPageAnchoredBoxes = (tone: string, side: 'right' | 'left', pulseFresh: boolean): boolean => {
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
        ov.dataset.style = indicatorStyle;
        ov.dataset.side = side;
        const w = ov.parentElement?.getBoundingClientRect().width ?? primary.refRect.width;
        ov.style.setProperty('--indicator-scale', indicatorScaleFor(w));
      }
      return true;
    }
    observePage(primary.pageEl);
    clearPageOverlays();

    const byPage = new Map<HTMLElement, { overlay: HTMLElement; scale: string }>();
    const getOverlay = (pageEl: HTMLElement, width: number) => {
      const existing = byPage.get(pageEl);
      if (existing) return existing.overlay;
      const ov = document.createElement('div');
      ov.className = 'agent-page-overlay';
      ov.dataset.agent = tone;
      ov.dataset.style = indicatorStyle;
      ov.dataset.side = side;
      const scale = indicatorScaleFor(width);
      ov.style.setProperty('--indicator-scale', scale);
      pageEl.append(ov);
      pageOverlays.push(ov);
      byPage.set(pageEl, { overlay: ov, scale });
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
    boxEl.innerHTML = '<i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>';
    placePercentBox(boxEl, landedCustomBox.box);
    if (pinnedBoxes.length > 0) {
      const badge = document.createElement('span');
      badge.className = 'agent-box-num';
      badge.textContent = String(pinnedBoxes.length + 1);
      boxEl.append(badge);
    }
    primaryOv.append(boxEl);

    for (const ov of pageOverlays) {
      if (pulseFresh) {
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
      el.style.left = `${a.target.left.toFixed(1)}px`;
      el.style.top = `${a.target.top.toFixed(1)}px`;
      el.style.width = `${a.target.width.toFixed(1)}px`;
      el.style.height = `${a.target.height.toFixed(1)}px`;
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
    indicator.dataset.agent = tone;
    indicator.dataset.style = indicatorStyle;
    indicator.dataset.side = anchor.side;
    flyer.dataset.agent = tone;
    flyerCard.dataset.agent = tone;

    const anchoredToPage = renderPageAnchoredBoxes(tone, anchor.side, pulseFresh);
    const { left, top, width, height } = anchor.target;
    if (anchoredToPage) {
      // Boxes live inside .pdf-page in % coordinates; keep only the floating tether in the viewport layer.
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

    // Hide floating carrier & tether cleanly if the target page is turned away or scrolled out of pane view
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

    // Horizontal tether from target edge to icon edge
    const edgeX = anchor.side === 'right' ? left + width : left;
    const iconEdgeX = anchor.side === 'right' ? anchor.x - 18 : anchor.x + 18;
    const tLeft = Math.min(edgeX, iconEdgeX);
    const tWidth = Math.max(0, Math.abs(iconEdgeX - edgeX));
    tether.style.left = `${tLeft.toFixed(1)}px`;
    tether.style.top = `${anchor.y.toFixed(1)}px`;
    tether.style.width = `${tWidth.toFixed(1)}px`;
    tether.hidden = offscreen || tWidth < 4;

    indicator.hidden = false;
    if (pulseFresh && !motionDisabled()) {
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
    if (motionDisabled()) {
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

  const currentLandedAnchor = (): ResolvedAnchor & { labelPlace: LabelPlacement; comment: CommentPlacement } => {
    if (landedCustomBox) return resolveNormalizedBoxAnchor(surface, landedCustomBox.box, landedCustomBox.note, landedCustomBox.page);
    const a = resolveDocumentAnchor(surface, landedStopIdx);
    const { pane, refRect } = resolveSurfaceRect(surface);
    const comment = resolveCommentPlacement(pane, refRect, a.y, a.side);
    return { ...a, labelPlace: comment.mode, comment };
  };

  const syncLandedPosition = () => {
    if (!landed || flyer.hidden || flightRaf !== null) return;
    if (trackRaf !== null) return;
    trackRaf = requestAnimationFrame(() => {
      trackRaf = null;
      if (!landed || flyer.hidden || flightRaf !== null) return;
      const anchor = currentLandedAnchor();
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
    cancelFlight();
    landed = false;
    indicator.classList.remove('is-active');
    indicator.hidden = true;

    const key = `${agent.kind}:${agent.name}`;
    const stopIdx = targetIdx++;
    landedStopIdx = stopIdx;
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

    if (custom) {
      // Auto-scroll target box into the vertical center of the pane when zoomed in / partially offscreen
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

    const dest: ResolvedAnchor & { labelPlace: LabelPlacement; comment: CommentPlacement } = custom
      ? resolveNormalizedBoxAnchor(surface, custom.box, custom.note, custom.page)
      : (() => {
          const a = resolveDocumentAnchor(surface, stopIdx);
          const { pane, refRect } = resolveSurfaceRect(surface);
          const comment = resolveCommentPlacement(pane, refRect, a.y, a.side);
          return { ...a, labelPlace: comment.mode, comment };
        })();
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
    applyFlyerPosition(from.x, from.y, dest.comment);

    // Paint the target highlight IMMEDIATELY at t=0 so the user's eye locks on with zero delay while the icon zips over.
    renderIndicator(dest, true);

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

    if (motionDisabled()) {
      finishLand();
      return;
    }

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
    if (now - (lastActionAt.get(key) ?? 0) < 300) return;
    lastActionAt.set(key, now);

    const isArrival = (action.method === 'show' || action.method === 'brief') && Boolean(action.path || action.target);
    if (!isArrival) {
      if (!flyer.hidden && flyerKey === key) flyerIcon?.setState('acting');
      return;
    }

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
