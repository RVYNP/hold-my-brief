// Reshoots the README's two pictures, both 838 px wide at 2× (the width of the README column on github.com):
//  - docs/media/pinned.png: the compact window (420 × 620) at actual size, kept on top of a code editor on a Mac desktop. The reader
//    window is a real capture of the current UI (Brief theme, light mode); the desk and the editor around it are drawn, and the editor
//    shows this repository's own src/style.css.
//  - docs/media/drift.png: the app reading its own requirements, the "Document model" row outlined, in front of the app as built (two
//    documents in tabs, split into two panes, beside the library). Both windows are captures.
// Usage: node scripts/reshoot-media.mjs <page-document.pdf> <book.epub>
//        A public-domain scan with a text layer, e.g. the Internet Archive's "The Half-Tone Process" (1895); the README shows its page 48.
//        A public-domain EPUB, e.g. Pride and Prejudice; the built app shows it beside the scan.
//        The dev server must be running (npm run dev); the script reads its address from HMB_URL (default http://127.0.0.1:1420/).
//        Run it on a Mac: it renders in WebKit, the engine of the app's WKWebView, with the app's own macOS window controls and the
//        system's fonts for the desk. Elsewhere it falls back to Chromium, which is fine for checking a change but not for committing.
//        With sharp installed (`npm i --no-save sharp`) the PNG is palette-quantised, to about a third of its size.
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(join(process.cwd(), 'package.json'));
const { chromium, webkit } = require('playwright');

const MAC = process.platform === 'darwin';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MEDIA = join(ROOT, 'docs', 'media');
const URL = process.env.HMB_URL ?? 'http://127.0.0.1:1420/';
const [PDF, BOOK] = process.argv.slice(2);
if (!PDF || !BOOK) {
  console.error('usage: node scripts/reshoot-media.mjs <page-document.pdf> <book.epub>');
  process.exit(1);
}

const COMPACT = { width: 420, height: 620 };
// The desk: as wide as the README column, the reader 36 px below its top and 28 px from its right edge, overlapping the editor by 64 px.
const DESK = { width: 838, height: 676, readerTop: 36, overlap: 64 };
const BUILT = { width: 1080, height: 760 };
const PROFILES = mkdtempSync(join(tmpdir(), 'hmb-reshoot-'));
const engine = MAC ? webkit : chromium;

/**
 * Opens the app in a fresh profile at `viewport` (2×, light Brief theme, the platform's window controls), runs `act` on the page,
 * and returns what it returns.
 */
async function withWindow(viewport, act) {
  const options = { viewport, deviceScaleFactor: 2, colorScheme: 'light' };
  // WebKit's ephemeral contexts refuse files in IndexedDB; a profile on disk does not.
  const ctx = await engine.launchPersistentContext(mkdtempSync(join(PROFILES, 'p-')), options);
  const page = ctx.pages()[0] ?? await ctx.newPage();
  // The browser preview has no native frame: draw what the desktop app draws (src/window-controls.ts), and drop the preview's note.
  // WebKit runs init scripts before <html> exists, so both wait for the parsed document.
  await page.addInitScript(mac => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.classList.add(mac ? 'mac-titlebar' : 'windows-titlebar');
    const style = document.createElement('style'); style.textContent = '#preview-note { display: none !important; }'; document.head.append(style);
  }), MAC);
  await page.goto(URL);
  await page.evaluate(() => localStorage.setItem('hold-my-brief:appearance', JSON.stringify({ mode: 'system', palette: 'brief', accent: null, page: 'theme' })));
  await page.reload();
  await page.waitForTimeout(800);
  try { return await act(page); } finally { await ctx.close(); }
}

async function jumpTo(page, target) {
  await page.keyboard.press('Control+g');
  await page.waitForTimeout(400);
  await page.fill('#target', String(target));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1800);
}

async function pdfDrawn(page) {
  await page.waitForFunction(() => !document.querySelector('.pdf-render-status')).catch(() => {});
  await page.waitForTimeout(2500);
}

async function shot(page) {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  return page.locator('#app').screenshot();
}

/** The reader window: the print manual at page 48. */
const captureReader = () => withWindow(COMPACT, async page => {
  await page.setInputFiles('#file-input', PDF);
  await page.waitForTimeout(9000);
  await jumpTo(page, 48);
  await pdfDrawn(page);
  return shot(page);
});

/**
 * The compact window reading docs/floating-reader-prd.md three text steps down (so the table's three columns fit), at the
 * "Document model" row. Returns the capture and, in window px, the toolbar's height and the row's box, for the crop and outline.
 */
const captureRequirements = () => withWindow(COMPACT, async page => {
  await page.setInputFiles('#file-input', { name: 'floating-reader-prd.md', mimeType: 'text/markdown', buffer: readFileSync(join(ROOT, 'docs/floating-reader-prd.md')) });
  await page.waitForTimeout(2500);
  for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: /A−|Smaller text|Decrease/ }).first().click(); await page.waitForTimeout(300); }
  await page.mouse.move(0, 0);
  await page.locator('tr', { hasText: 'Document model' }).first().evaluate(row => row.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(800);
  const png = await shot(page);
  const app = await page.locator('#app').boundingBox();
  const bar = await page.locator('.toolbar').first().boundingBox();
  const row = await page.locator('tr', { hasText: 'Document model' }).first().boundingBox();
  return { png, toolbar: bar.y + bar.height - app.y, row: { x: row.x - app.x, y: row.y - app.y, width: row.width, height: row.height } };
});

/** The app as built: the scan and the book in tabs, the book split off to the right, the library panel open beside them. */
const captureBuilt = () => withWindow(BUILT, async page => {
  await page.setInputFiles('#file-input', PDF);
  await page.waitForTimeout(9000);
  await jumpTo(page, 48);
  await page.setInputFiles('#file-input', BOOK);
  await page.waitForTimeout(10000);
  await jumpTo(page, '40%');
  await page.keyboard.press('Control+Backslash');
  await page.waitForTimeout(2500);
  const library = page.locator('#library-rail [data-rail="library"]');
  if (await library.getAttribute('aria-pressed') !== 'true') await library.click();
  await page.waitForTimeout(800);
  await pdfDrawn(page);
  return shot(page);
});

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** A line of style.css with an editor's colouring: comments, custom properties, colours, strings, light-dark(). */
const highlight = line => /^\s*(\/\*|\*)/.test(line) ? `<span class="c">${esc(line)}</span>`
  : esc(line).replace(/(--[\w-]+)(:)/g, '<span class="pr">$1</span>$2').replace(/(#[0-9a-fA-F]{3,8})/g, '<span class="v">$1</span>')
    .replace(/('[^']*')/g, '<span class="s">$1</span>').replace(/\b(light-dark)\(/g, '<span class="f">$1</span>(');

/** The desk: a menu bar, the editor on the left, and the reader kept on top of the editor's right edge. */
function deskHtml(reader) {
  const { width: W, height: H, readerTop, overlap } = DESK;
  const first = 11; // style.css from its first theme token, so no comment is cut mid-word at the editor's edge
  const code = readFileSync(join(ROOT, 'src/style.css'), 'utf8').split(/\r?\n/).slice(first, first + 40)
    .map((line, i) => `<div class="ln"><i>${first + i + 1}</i><span>${highlight(line) || ' '}</span></div>`).join('');
  const sans = "-apple-system, 'SF Pro Text', 'Helvetica Neue', 'Segoe UI', sans-serif";
  const mono = "'SF Mono', Menlo, 'JetBrains Mono', Consolas, monospace";
  const editorWidth = W - 420 - 28 - 40 + overlap;
  const lights = '<span class="lights"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></span>';
  const menu = ['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Terminal', 'Window', 'Help'].map(item => `<span>${item}</span>`).join('');
  const status = `<span class="status">
    <svg width="16" height="12" viewBox="0 0 16 12" fill="currentColor"><path d="M8 11.5 5.6 9a3.4 3.4 0 0 1 4.8 0zM3.5 7a6.4 6.4 0 0 1 9 0l-1.1 1.1a4.9 4.9 0 0 0-6.8 0zM1.3 4.8a9.5 9.5 0 0 1 13.4 0l-1.1 1.1a8 8 0 0 0-11.2 0z"/></svg>
    <svg width="24" height="12" viewBox="0 0 24 12"><rect x=".5" y=".5" width="20" height="11" rx="3" fill="none" stroke="currentColor" opacity=".5"/><rect x="2" y="2" width="14" height="8" rx="1.5" fill="currentColor"/><rect x="21.5" y="4" width="1.5" height="4" rx=".7" fill="currentColor" opacity=".5"/></svg>
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1" y="2" width="12" height="4" rx="2"/><rect x="1" y="8" width="12" height="4" rx="2"/><circle cx="4" cy="4" r="1" fill="currentColor"/><circle cx="10" cy="10" r="1" fill="currentColor"/></svg>
    <span>Tue 4:52 PM</span></span>`;
  return `<style>
    * { box-sizing: border-box; } body { margin: 0; }
    .desk { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; font: 12px/1.4 ${sans}; color: #1a1a1a;
            background: radial-gradient(80% 90% at 85% 5%, #efe3cf 0%, transparent 60%), radial-gradient(90% 90% at 5% 100%, #b9c6cc 0%, transparent 65%), linear-gradient(160deg, #d9cfbf, #a8a294); }
    .menubar { position: absolute; inset: 0 0 auto; height: 24px; display: flex; align-items: center; gap: 18px; padding: 0 16px; background: rgba(246,246,246,.78); font: 13px ${sans}; color: #111; }
    .menubar b { font-weight: 700; } .apple { font-size: 15px; } .status { display: flex; align-items: center; gap: 14px; margin-left: auto; } .status svg { display: block; }
    .win { position: absolute; display: flex; flex-direction: column; overflow: hidden; background: #fff; border-radius: 10px; box-shadow: 0 0 0 .5px rgba(0,0,0,.28), 0 22px 70px 4px rgba(0,0,0,.34); }
    .bar { height: 28px; flex: none; display: flex; align-items: center; gap: 12px; padding-left: 12px; background: #ececec; color: #555; }
    .lights { display: flex; gap: 8px; } .lights i { width: 12px; height: 12px; border-radius: 50%; }
    .tabs { height: 30px; flex: none; display: flex; background: #f3f3f3; border-bottom: 1px solid #e5e5e5; font: 12px ${sans}; }
    .tabs span { display: flex; align-items: center; padding: 0 14px; color: #777; border-right: 1px solid #e5e5e5; } .tabs .on { background: #fff; color: #1a1a1a; }
    .editor { left: 20px; top: 44px; width: ${editorWidth}px; height: ${H - 72}px; }
    .code { flex: 1; padding: 8px 0; overflow: hidden; white-space: pre; font: 12px/19px ${mono}; }
    .ln { display: flex; } .ln i { flex: none; width: 40px; padding-right: 14px; text-align: right; font-style: normal; color: #a0a0a0; }
    .c { color: #6a8a5a; } .pr { color: #1f5fbf; } .v { color: #a3541c; } .s { color: #a11d6e; } .f { color: #795e26; }
    .reader { right: 28px; top: ${readerTop}px; width: ${COMPACT.width}px; } .reader img { display: block; width: ${COMPACT.width}px; }
  </style><div class="desk">
    <div class="menubar">${MAC ? '<span class="apple">&#xF8FF;</span>' : ''}<b>Code</b>${menu}${status}</div>
    <div class="win editor"><div class="bar">${lights}style.css — hold-my-brief</div><div class="tabs"><span class="on">style.css</span><span>main.ts</span></div><div class="code">${code}</div></div>
    <div class="win reader"><img src="data:image/png;base64,${reader.toString('base64')}"></div>
  </div>`;
}

/**
 * The drift picture on white: the built app (580 px wide) at the back left, and in front of it, at actual size, the requirements
 * window cut to its toolbar and the rows around "Document model", that row outlined in the accent.
 */
function driftHtml(built, req) {
  const W = 838, builtWidth = 580, builtHeight = builtWidth * BUILT.height / BUILT.width;
  const slice = { top: req.row.y - 64, height: req.row.height + 128 }; // the row and about a row's height either side
  const reqHeight = req.toolbar + slice.height;
  const reqTop = 16 + builtHeight - reqHeight + 56, height = Math.max(16 + builtHeight, reqTop + reqHeight) + 24;
  const src = png => `data:image/png;base64,${png.toString('base64')}`;
  const shadow = 'border-radius: 8px; box-shadow: 0 0 0 .5px rgba(0,0,0,.28), 0 14px 40px rgba(0,0,0,.18)';
  return `<style>body { margin: 0; } .sheet { position: relative; width: ${W}px; height: ${height}px; background: #fff; }</style><div class="sheet">
    <img src="${src(built)}" style="position: absolute; left: 16px; top: 16px; width: ${builtWidth}px; ${shadow}">
    <div style="position: absolute; right: 16px; top: ${reqTop}px; width: ${COMPACT.width}px; height: ${reqHeight}px; overflow: hidden; background: #fff; ${shadow}">
      <div style="height: ${req.toolbar}px; overflow: hidden"><img src="${src(req.png)}" style="display: block; width: ${COMPACT.width}px"></div>
      <div style="position: relative; height: ${slice.height}px; overflow: hidden">
        <img src="${src(req.png)}" style="position: absolute; left: 0; top: ${-slice.top}px; width: ${COMPACT.width}px">
        <div style="position: absolute; left: ${req.row.x - 3}px; top: ${req.row.y - slice.top - 3}px; width: ${req.row.width + 6}px; height: ${req.row.height + 6}px; border: 2px solid #e13a3a; border-radius: 6px"></div>
      </div>
    </div></div>`;
}

const [reader, requirements, built] = [await captureReader(), await captureRequirements(), await captureBuilt()];
const browser = await engine.launch();
const render = async (html, selector) => {
  const page = await browser.newPage({ viewport: { width: 838, height: 800 }, deviceScaleFactor: 2 });
  await page.setContent(html);
  await page.waitForTimeout(300);
  const png = await page.locator(selector).screenshot();
  await page.close();
  return png;
};
const pictures = { 'pinned.png': await render(deskHtml(reader), '.desk'), 'drift.png': await render(driftHtml(built, requirements), '.sheet') };
await browser.close();
rmSync(PROFILES, { recursive: true, force: true });

let sharp;
try { sharp = require('sharp'); } catch { console.log('sharp is not installed: the PNGs are left as captured'); }
for (const [name, png] of Object.entries(pictures)) {
  writeFileSync(join(MEDIA, name), sharp ? await sharp(png).png({ compressionLevel: 9, effort: 10, palette: true, quality: 92, colours: 256, dither: 0.8 }).toBuffer() : png);
  console.log(`wrote docs/media/${name}${MAC ? '' : ' (Chromium: check only, retake on a Mac before committing)'}`);
}
