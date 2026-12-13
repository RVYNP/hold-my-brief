/**
 * Exact & whitespace/punctuation-tolerant DOM phrase matcher (zero dependencies).
 *
 * Builds a single-pass normalized flat string via `TreeWalker(SHOW_TEXT)` with parallel
 * index maps back to `(Text, utf16Offset)`, so phrases spanning inline tags (`<strong>`,
 * `<code>`, `<em>`, PDF.js `.textLayer` spans) resolve to an exact DOM `Range` without
 * mutating the DOM.
 */

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const BLOCK_TAGS = new Set([
  'P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'TR', 'TD', 'TH', 'BLOCKQUOTE', 'PRE', 'BR', 'HR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER',
]);

function foldChar(ch: string): string {
  switch (ch) {
    case '\u2018': case '\u2019': case '\u2032': return "'";
    case '\u201C': case '\u201D': case '\u2033': return '"';
    case '\u2013': case '\u2014': case '\u2212': return '-';
    case '\u00A0': return ' ';
    default: return ch;
  }
}

export function normalizeQuery(query: string): string {
  let out = '';
  let lastSpace = true;
  for (const raw of query.normalize('NFKC')) {
    if (raw === '\u00AD') continue;
    const ch = foldChar(raw).toLocaleLowerCase();
    if (/\s/.test(ch)) {
      if (!lastSpace) { out += ' '; lastSpace = true; }
    } else {
      out += ch;
      lastSpace = false;
    }
  }
  return out.trim();
}

function stripPunct(s: string): string {
  return s.replace(/[^\p{L}\p{N}]+/gu, '');
}

type FlatDomIndex = {
  norm: string;
  nodes: Text[];
  nodeIdx: number[];
  charOff: number[];
};

function nearestBlock(node: Node, stopAt: Node): Element | null {
  let cur: Node | null = node.parentNode;
  while (cur && cur !== stopAt) {
    if (cur.nodeType === 1 && BLOCK_TAGS.has((cur as Element).tagName)) return cur as Element;
    cur = cur.parentNode;
  }
  return null;
}

function buildFlatIndex(root: Node): FlatDomIndex {
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes: Text[] = [];
  const nodeIdx: number[] = [];
  const charOff: number[] = [];
  let norm = '';
  let lastSpace = true;
  let lastBlock: Element | null = null;

  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    const parent = cur.parentElement;
    if (parent && (SKIP_TAGS.has(parent.tagName) || parent.closest('[aria-hidden="true"]'))) continue;
    const text = cur.nodeValue ?? '';
    if (!text) continue;

    const block = nearestBlock(cur, root);
    if (block !== lastBlock && !lastSpace && norm.length > 0) {
      norm += ' ';
      nodeIdx.push(nodes.length - 1);
      charOff.push(nodes[nodes.length - 1].length);
      lastSpace = true;
    }
    lastBlock = block;

    const idx = nodes.length;
    nodes.push(cur as Text);

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\u00AD') continue;
      // Handle basic NFKC ligatures (e.g. ﬁ -> fi) while preserving exact UTF-16 offset
      const expanded = foldChar(ch).normalize('NFKC').toLocaleLowerCase();
      for (let j = 0; j < expanded.length; j++) {
        const ec = expanded[j];
        if (/\s/.test(ec)) {
          if (!lastSpace) {
            norm += ' ';
            nodeIdx.push(idx);
            charOff.push(i);
            lastSpace = true;
          }
        } else {
          norm += ec;
          nodeIdx.push(idx);
          charOff.push(i);
          lastSpace = false;
        }
      }
    }
  }
  return { norm, nodes, nodeIdx, charOff };
}

/**
 * Finds `query` inside `root` (exact normalized match first, then punctuation-stripped match)
 * and returns a live DOM `Range` covering the matched text, or `null` if not found.
 */
export function findPhraseRange(root: Node, query: string): Range | null {
  const needle = normalizeQuery(query);
  if (!needle) return null;
  const flat = buildFlatIndex(root);
  if (!flat.norm) return null;

  let start = flat.norm.indexOf(needle);
  let end = start >= 0 ? start + needle.length : -1;

  // Tier 2 fallback: punctuation-stripped match (handles inline code backticks, OCR punctuation drift)
  if (start < 0) {
    const bareNeedle = stripPunct(needle);
    if (bareNeedle.length >= 3) {
      const bareToNorm: number[] = [];
      let bareHay = '';
      for (let i = 0; i < flat.norm.length; i++) {
        const c = flat.norm[i];
        if (/[\p{L}\p{N}]/u.test(c)) {
          bareHay += c;
          bareToNorm.push(i);
        }
      }
      const bStart = bareHay.indexOf(bareNeedle);
      if (bStart >= 0) {
        start = bareToNorm[bStart];
        end = bareToNorm[bStart + bareNeedle.length - 1] + 1;
      }
    }
  }

  if (start < 0 || end <= start || end > flat.nodeIdx.length) return null;
  const startNode = flat.nodes[flat.nodeIdx[start]];
  const startOffset = flat.charOff[start];
  const endNode = flat.nodes[flat.nodeIdx[end - 1]];
  const endOffset = Math.min(endNode.length, flat.charOff[end - 1] + 1);

  const doc = root.ownerDocument ?? (root as Document);
  const range = doc.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}

/**
 * Converts a DOM `Range`'s bounding rect into a normalized `0..1` `[x, y, w, h]` box
 * relative to `container`, or `null` if the range has zero area.
 */
export function rangeToNormalizedBox(range: Range, container: Element): [number, number, number, number] | null {
  const cr = container.getBoundingClientRect();
  if (cr.width <= 0 || cr.height <= 0) return null;
  const rects = Array.from(range.getClientRects()).filter(r => r.width > 0.5 && r.height > 0.5);
  const r = rects.length ? rects.reduce((acc, cur) => ({
    left: Math.min(acc.left, cur.left),
    top: Math.min(acc.top, cur.top),
    right: Math.max(acc.right, cur.right),
    bottom: Math.max(acc.bottom, cur.bottom),
  }), { left: rects[0].left, top: rects[0].top, right: rects[0].right, bottom: rects[0].bottom }) : range.getBoundingClientRect();
  if (r.right - r.left <= 0.5 || r.bottom - r.top <= 0.5) return null;
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const round3 = (v: number) => Math.round(clamp01(v) * 1000) / 1000;
  const x = round3((r.left - cr.left) / cr.width);
  const y = round3((r.top - cr.top) / cr.height);
  const w = round3(Math.max(0.015, (r.right - r.left) / cr.width));
  const h = round3(Math.max(0.012, (r.bottom - r.top) / cr.height));
  return [x, y, w, h];
}
