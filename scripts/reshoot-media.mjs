// Reshoots the README picture, docs/media/pinned.png: the compact window (420 × 620) at actual size, kept on top of a code editor on a
// Mac desktop. The reader window is a real capture of the current UI (Brief theme, light mode); the desk and the editor around it are
// drawn, and the editor shows this repository's own src/style.css. The image is 838 px wide at 2× (the width of the README column on
// github.com), so the window shows there at its real size.
// Usage: node scripts/reshoot-media.mjs <page-document.pdf>
//        A public-domain scan with a text layer, e.g. the Internet Archive's "The Half-Tone Process" (1895); the README shows its page 48.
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
const OUT = join(ROOT, 'docs', 'media', 'pinned.png');
const URL = process.env.HMB_URL ?? 'http://127.0.0.1:1420/';
const [PDF] = process.argv.slice(2);
if (!PDF) {
  console.error('usage: node scripts/reshoot-media.mjs <page-document.pdf>');
  process.exit(1);
}

const COMPACT = { width: 420, height: 620 };
// The desk: as wide as the README column, the reader 36 px below its top and 28 px from its right edge, overlapping the editor by 64 px.
const DESK = { width: 838, height: 676, readerTop: 36, overlap: 64 };
const PROFILE = mkdtempSync(join(tmpdir(), 'hmb-reshoot-'));
const engine = MAC ? webkit : chromium;

/** The reader window, captured at 2×: the print manual at page 48, in the app's light Brief theme with its platform window controls. */
async function captureReader() {
  const options = { viewport: COMPACT, deviceScaleFactor: 2, colorScheme: 'light' };
  // WebKit's ephemeral contexts refuse files in IndexedDB; a profile on disk does not.
  const ctx = await engine.launchPersistentContext(PROFILE, options);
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
  await page.setInputFiles('#file-input', PDF);
  await page.waitForTimeout(9000);
  await page.keyboard.press('Control+g');
  await page.waitForTimeout(400);
  await page.fill('#target', '48');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.pdf-render-status')).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  const png = await page.locator('#app').screenshot();
  await ctx.close();
  return png;
}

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

const reader = await captureReader();
const browser = await engine.launch();
const page = await browser.newPage({ viewport: { width: DESK.width, height: DESK.height }, deviceScaleFactor: 2 });
await page.setContent(deskHtml(reader));
await page.waitForTimeout(300);
const desk = await page.locator('.desk').screenshot();
await browser.close();
rmSync(PROFILE, { recursive: true, force: true });

let sharp;
try { sharp = require('sharp'); } catch { console.log('sharp is not installed: the PNG is left as captured'); }
writeFileSync(OUT, sharp ? await sharp(desk).png({ compressionLevel: 9, effort: 10, palette: true, quality: 92, colours: 256, dither: 0.8 }).toBuffer() : desk);
console.log(`wrote ${OUT}${MAC ? '' : ' (Chromium: check only, retake on a Mac before committing)'}`);
