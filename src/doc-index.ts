// Background PDF ingest indexer:
// - Layer 1: extracts per-page text blocks with normalized 0..1 bounding boxes `[x, y, w, h]`
//   and `imageOnly` flags into the local Rust `doc-index` disk cache (auto-invalidated on file change).
// - Layer 2: pre-renders numbered 9-up JPEG contact sheets (`p.1..9`, plus `p.10..18` when scanned)
//   so `view_contact_sheet` responds instantaneously when the BYOK assistant skims a PDF.
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { putDocIndex, putDocSheet, readDocIndex, readDocSheet, readLibraryRange } from './bridge';
import type { TextBlock, VisualSnapshot } from './types';

export type DocPageIndex = { page: number; imageOnly: boolean; blocks: TextBlock[] };
export type DocIndex = { v: 1; numPages: number; pages: DocPageIndex[] };

const MAX_INDEX_PAGES = 120;
const FIRST_CHUNK = 64 * 1024;
const RANGE_CHUNK = 256 * 1024;
const clamp01 = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const round3 = (n: number) => Math.round(clamp01(n) * 1000) / 1000;
const yieldTick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** Parses a cached Layer 1 JSON index safely, returning `null` on malformed or mismatched version. */
export function parseDocIndex(raw: string | null | undefined): DocIndex | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DocIndex>;
    if (parsed?.v !== 1 || typeof parsed.numPages !== 'number' || !Array.isArray(parsed.pages)) return null;
    return parsed as DocIndex;
  } catch {
    return null;
  }
}

/** Extracts grouped reading blocks with normalized `0..1` boxes `[x, y, w, h]` from one PDF page. */
export async function extractPdfPageBlocks(
  page: PDFPageProxy,
  pageNum: number,
  rotation = 0,
  limit = 10_000,
): Promise<DocPageIndex> {
  const viewport = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
  const content = await page.getTextContent();

  type ItemBox = { text: string; x0: number; y0: number; x1: number; y1: number; h: number };
  const items: ItemBox[] = [];
  for (const raw of content.items) {
    if (!('str' in raw) || !raw.str.trim()) continue;
    const tr = raw.transform;
    const fontH = Math.max(4, Math.hypot(tr[2], tr[3]) || Math.hypot(tr[0], tr[1]) || 10);
    const w = Math.max(fontH * 0.4, raw.width || 0);
    const p1 = viewport.convertToViewportPoint(tr[4], tr[5]);
    const p2 = viewport.convertToViewportPoint(tr[4] + w, tr[5] + fontH);
    const x0 = Math.min(p1[0], p2[0]) / viewport.width;
    const x1 = Math.max(p1[0], p2[0]) / viewport.width;
    const y0 = Math.min(p1[1], p2[1]) / viewport.height;
    const y1 = Math.max(p1[1], p2[1]) / viewport.height;
    items.push({ text: raw.str.trim(), x0, y0, x1, y1, h: Math.max(0.008, y1 - y0) });
  }

  const blocks: TextBlock[] = [];
  let cur: { parts: string[]; x0: number; y0: number; x1: number; y1: number; lastH: number } | undefined;
  let totalChars = 0;
  const flush = () => {
    if (!cur) return;
    const text = cur.parts.join(' ').replace(/\s+/g, ' ').trim();
    if (text) {
      blocks.push({
        page: pageNum,
        text,
        box: [round3(cur.x0), round3(cur.y0), round3(Math.max(0.01, cur.x1 - cur.x0)), round3(Math.max(0.01, cur.y1 - cur.y0))],
      });
      totalChars += text.length;
    }
    cur = undefined;
  };

  for (const it of items) {
    if (blocks.length >= 80 || totalChars >= limit) break;
    const sameBlock = cur
      && it.y0 - cur.y1 <= Math.max(cur.lastH, it.h) * 1.35
      && it.y0 >= cur.y0 - cur.lastH * 0.6
      && it.x0 <= cur.x1 + 0.18
      && it.x1 >= cur.x0 - 0.18
      && cur.parts.join(' ').length < 480;
    if (sameBlock && cur) {
      cur.parts.push(it.text);
      cur.x0 = Math.min(cur.x0, it.x0);
      cur.y0 = Math.min(cur.y0, it.y0);
      cur.x1 = Math.max(cur.x1, it.x1);
      cur.y1 = Math.max(cur.y1, it.y1);
      cur.lastH = it.h;
    } else {
      flush();
      cur = { parts: [it.text], x0: it.x0, y0: it.y0, x1: it.x1, y1: it.y1, lastH: it.h };
    }
  }
  flush();

  return { page: pageNum, imageOnly: blocks.length === 0, blocks };
}

/** Overlays a faint 0.1–0.9 normalized coordinate ruler along margins and hairlines for vision-based pointing. */
export function drawCoordinateGrid(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(99, 125, 255, 0.30)';
  ctx.lineWidth = Math.max(1, Math.round(Math.min(width, height) / 900));
  ctx.setLineDash([4, 4]);
  for (let i = 1; i <= 9; i++) {
    const frac = i / 10;
    const x = Math.round(width * frac) + 0.5;
    const y = Math.round(height * frac) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const fontSize = Math.max(11, Math.min(16, Math.round(Math.min(width, height) / 68)));
  ctx.font = `700 ${fontSize}px ui-monospace, Menlo, monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const pillH = fontSize + 6;
  const pillW = Math.round(fontSize * 2.5);
  for (let i = 1; i <= 9; i++) {
    const frac = i / 10;
    const label = frac.toFixed(1);
    const x = Math.round(width * frac);
    const y = Math.round(height * frac);
    // Top ruler pill
    ctx.fillStyle = 'rgba(18, 19, 28, 0.76)';
    ctx.fillRect(x - pillW / 2, 4, pillW, pillH);
    ctx.fillStyle = '#e8ecff';
    ctx.fillText(label, x, 4 + pillH / 2);
    // Left ruler pill
    ctx.fillStyle = 'rgba(18, 19, 28, 0.76)';
    ctx.fillRect(4, y - pillH / 2, pillW, pillH);
    ctx.fillStyle = '#e8ecff';
    ctx.fillText(label, 4 + pillW / 2, y);
  }
  ctx.restore();
}

/** Renders a numbered multi-page contact sheet (2..12 pages) as an inline JPEG snapshot. */
export async function renderPdfContactSheet(
  doc: PDFDocumentProxy,
  pages: readonly number[],
  rotation = 0,
): Promise<VisualSnapshot> {
  const cols = pages.length <= 4 ? 2 : pages.length <= 9 ? 3 : 4;
  const rows = Math.ceil(pages.length / cols);
  const tileW = 360, tileH = 440, gap = 14, pad = 16;
  const sheet = document.createElement('canvas');
  sheet.width = pad * 2 + cols * tileW + (cols - 1) * gap;
  sheet.height = pad * 2 + rows * tileH + (rows - 1) * gap;
  const sctx = sheet.getContext('2d');
  if (!sctx) throw new Error('Could not render contact sheet.');
  sctx.fillStyle = '#18171e';
  sctx.fillRect(0, 0, sheet.width, sheet.height);

  for (let idx = 0; idx < pages.length; idx++) {
    const pNum = pages[idx];
    const page = await doc.getPage(pNum);
    const base = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
    const scale = Math.min(tileW / Math.max(1, base.width), tileH / Math.max(1, base.height));
    const vp = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
    const tile = document.createElement('canvas');
    tile.width = Math.max(1, Math.round(vp.width));
    tile.height = Math.max(1, Math.round(vp.height));
    const tctx = tile.getContext('2d');
    if (!tctx) continue;
    tctx.fillStyle = '#ffffff';
    tctx.fillRect(0, 0, tile.width, tile.height);
    await page.render({ canvas: tile, canvasContext: tctx, viewport: vp }).promise;

    const col = idx % cols, row = Math.floor(idx / cols);
    const tx = pad + col * (tileW + gap) + Math.floor((tileW - tile.width) / 2);
    const ty = pad + row * (tileH + gap) + Math.floor((tileH - tile.height) / 2);
    sctx.drawImage(tile, tx, ty);

    const badge = `p.${pNum}`;
    sctx.font = '700 18px ui-monospace, Menlo, monospace';
    const bw = Math.ceil(sctx.measureText(badge).width) + 16;
    sctx.fillStyle = 'rgba(20, 19, 26, 0.86)';
    sctx.fillRect(tx + 6, ty + 6, bw, 26);
    sctx.fillStyle = '#ffffff';
    sctx.fillText(badge, tx + 14, ty + 25);
  }

  const dataUrl = sheet.toDataURL('image/jpeg', 0.82);
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return {
    label: `Contact sheet · pages ${pages[0]}–${pages[pages.length - 1]} (${pages.length} pages)`,
    mediaType: 'image/jpeg',
    base64,
    width: sheet.width,
    height: sheet.height,
    pages: [...pages],
  };
}

/**
 * Ensures Layer 1 (per-page text blocks + imageOnly flags) and Layer 2 (first contact sheet)
 * are cached on disk for an already-open PDFDocumentProxy. Safe to fire-and-forget on open.
 */
export async function warmOpenPdfIndex(
  doc: PDFDocumentProxy,
  path: string,
  cancelled: () => boolean = () => false,
): Promise<DocIndex | null> {
  if (!path) return null;
  let index = parseDocIndex(await readDocIndex(path));
  if (!index) {
    const count = Math.min(doc.numPages, MAX_INDEX_PAGES);
    const pages: DocPageIndex[] = [];
    for (let p = 1; p <= count; p++) {
      if (cancelled()) return null;
      const page = await doc.getPage(p);
      pages.push(await extractPdfPageBlocks(page, p, 0, 8_000));
      await yieldTick();
    }
    if (cancelled()) return null;
    index = { v: 1, numPages: doc.numPages, pages };
    await putDocIndex(path, JSON.stringify(index));
  }

  // Layer 2: pre-warm the opening 9-up contact sheet (and 10..18 if document has scanned pages)
  const prewarmSheet = async (start: number, count: number) => {
    if (cancelled() || start > doc.numPages) return;
    const actual = Math.min(count, doc.numPages - start + 1);
    if (actual < 2) return;
    const existing = await readDocSheet(path, start, actual);
    if (existing || cancelled()) return;
    const list = Array.from({ length: actual }, (_, i) => start + i);
    const snap = await renderPdfContactSheet(doc, list, 0);
    if (!cancelled()) await putDocSheet(path, start, actual, { base64: snap.base64, width: snap.width, height: snap.height });
  };

  await prewarmSheet(1, 9);
  if (index.pages.some(p => p.imageOnly) && doc.numPages > 9) {
    await prewarmSheet(10, 9);
  }
  return index;
}

// ---- Background Library Ingest Queue (runs quietly after Add files / Index folder) ----

const ingestQueue: string[] = [];
const queuedSet = new Set<string>();
let ingestRunning = false;

async function indexLibraryPdf(path: string): Promise<void> {
  // Fast skip if Layer 1 index + opening contact sheet are already cached
  const existing = parseDocIndex(await readDocIndex(path));
  if (existing && (existing.numPages < 2 || await readDocSheet(path, 1, Math.min(9, existing.numPages)))) return;

  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerURL;
  const first = await readLibraryRange(path, 0, FIRST_CHUNK);
  const transport = new pdfjs.PDFDataRangeTransport(first.total, first.bytes);
  transport.requestDataRange = (begin: number, end: number) => {
    void readLibraryRange(path, begin, end - begin)
      .then(chunk => {
        if (chunk.key !== first.key) throw new Error('File changed during ingest.');
        transport.onDataRange(begin, chunk.bytes);
      })
      .catch(() => transport.abort());
  };
  const task = pdfjs.getDocument({ range: transport, rangeChunkSize: RANGE_CHUNK, disableAutoFetch: true, disableStream: true });
  try {
    const doc = await task.promise;
    await warmOpenPdfIndex(doc, path);
  } finally {
    await task.destroy().catch(() => {});
  }
}

async function drainIngestQueue(): Promise<void> {
  if (ingestRunning) return;
  ingestRunning = true;
  try {
    while (ingestQueue.length > 0) {
      const path = ingestQueue.shift()!;
      queuedSet.delete(path);
      try {
        await indexLibraryPdf(path);
      } catch {
        // Best-effort background ingest: never disrupt the user's reading session
      }
      await yieldTick();
    }
  } finally {
    ingestRunning = false;
  }
}

/** Queues newly imported PDF library paths for low-priority background Layer 1 + Layer 2 indexing. */
export function enqueueLibraryPdfIngest(paths: readonly string[]): void {
  let added = 0;
  for (const path of paths) {
    if (added >= 20) break;
    if (!path || queuedSet.has(path)) continue;
    queuedSet.add(path);
    ingestQueue.push(path);
    added++;
  }
  if (added > 0) void drainIngestQueue();
}
