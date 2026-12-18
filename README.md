<p align="center">
  <img src="docs/media/hero.png" alt="Hold My Brief with a 19th century print manual open as a two-page spread, beside the compact window reading Pride and Prejudice" width="880">
</p>

<h1 align="center">Hold My Brief</h1>

<p align="center">
  <b>A reader that holds.</b><br>
  A small reading window that stays on top of your work and remembers exactly where you left off.
</p>

<p align="center">
  <img alt="Windows and macOS" src="https://img.shields.io/badge/Windows%20%C2%B7%20macOS-desktop-1A1815?style=flat-square">
  <img alt="17 themes: seven in light and dark, ten glow" src="https://img.shields.io/badge/themes-17%20%C2%B7%20light%20%C2%B7%20dark%20%C2%B7%20glow-1A1815?style=flat-square">
  <img alt="No accounts, no tracking" src="https://img.shields.io/badge/private-no%20accounts%20%C2%B7%20no%20tracking-1A1815?style=flat-square">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-FA4848?style=flat-square"></a>
</p>

<p align="center">
  <a href="#download"><b>Download for Windows or Mac</b></a> · <a href="docs/user-guide.md">User guide</a> · <a href="docs/agent-control.md">Agent sidecar (<code>hmb</code>)</a>
</p>

---

## Why it exists

Reading while you work usually means juggling a full-size viewer and losing your place.

Hold My Brief is a pocket-sized window for that. Pin it on top, lock its size, and pick up tomorrow
where you stopped. PDF, EPUB, Markdown, text and images. Your files never leave your computer.

<p align="center">
  <img src="docs/media/desktop.png" alt="Hold My Brief pinned in the top-right corner of a cluttered Windows desktop, above a code editor and a browser" width="880">
  <br><sub><b>Pinned</b> above an editor, a browser and a desktop full of files</sub>
</p>

> **Note:** Hold My Brief was previously developed under the name **Float Reader**. The rename
> moves the application-data folder (see the [user guide](docs/user-guide.md#saved-reading-data));
> saved reading positions and libraries from Float Reader builds are not migrated.

## What it does

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Stays where you put it</h3>
      <b>Keep on top</b> (in Settings) keeps it above other apps. <b>Lock size</b> fixes its size.
    </td>
    <td width="50%" valign="top">
      <h3>Remembers your place</h3>
      Reopen a book next week, even renamed, and you're on the same page.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>One tab per document</h3>
      Everything opens in its own tab. Switch with ⌘1–9 on a Mac or Alt+1–9 on Windows (9 is the last
      tab), close with ⌘W or Ctrl+W. Drop files on the window or the tab bar to open them as tabs. The toolbar shows only the
      open documents; Home is the first icon of the rail. Split the window into up to four panes, each with its own tabs.
    </td>
    <td valign="top">
      <h3>Your folders, as a tree</h3>
      A slim icon rail (Home, Add files, Library, Search, Settings) and one docked library panel: favorites,
      collections, then watched folders, subfolders and documents, each with how far you got
      (<code>p. 62 / 88</code>, <code>37 %</code>, <code>Finished</code>). Type to filter.
      A scan called <code>source.pdf</code> goes by its folder's name.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Reads what you read</h3>
      Faithful PDF pages, reflowing books. Press Ctrl+K to jump to a page, a phrase or a command.
    </td>
    <td valign="top">
      <h3>Opens like a book</h3>
      Two pages side by side, a strip of page previews, and zoom in true size: 100% is actual size.
      Ctrl+scroll (⌘+scroll on a Mac) or a pinch zooms toward the pointer; drag the page by hand.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>A library for your references</h3>
      Collections, favorites, search, or index a whole folder. Sub-collections become shelves, and
      books without a cover get a generated one. New arrivals land in an intake sheet. Your files are
      never copied or moved.
    </td>
    <td valign="top">
      <h3>Fits your space</h3>
      One slim toolbar and a progress line leave the page 94% of the window. Seventeen themes: seven
      in light and dark, ten glow themes with a mood of their own. Your own accent, AA contrast
      throughout.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Ask it, if you want to</h3>
      Bring your own Anthropic, OpenRouter or OpenAI key and choose <b>Ask the assistant</b>: "where
      does Darcy first appear?", "switch to dark". It reads text blocks, scanned pages (via on-device
      Apple Vision OCR on macOS) and inline page snapshots, and can point straight to passages with a
      Focus Halo highlight. Off until you add a key.
    </td>
    <td valign="top">
      <h3>Visual sidecar for coding agents</h3>
      <b>Agent control</b> (on by default; turn it off in <b>Settings → Agent control</b>) lets local
      agents drive Hold My Brief via the <code>hmb</code> CLI or <code>hmb mcp</code>: push live
      Markdown/SVG/chart briefs, jump to exact DOM or OCR text matches (<code>--match</code> /
      <code>--match-all</code>) with smart-margin comments, and switch open tabs without reloading.
      Each of 13 named agents (plus <code>other</code> and <code>unknown</code>) gets a procedural
      <b>Marker Kit</b> icon and colour.
    </td>
  </tr>
</table>

**Home** is a heading over a few quiet sections: **Recently opened** (one card, the document you looked at last, with its
type and how far you got), **Continue reading** (what you started and haven't finished), then one shelf for each type of
file in your library: **PDFs**, **EPUBs**, **Markdown**, **Text** and **Images**. Shelves scroll sideways; opening a reference keeps
its original format.

<p align="center">
  <img src="docs/media/home.png" alt="Home, opened from the icon rail: one Recently opened card for the print manual at p. 48 / 146, then Continue reading with the manual, Pride and Prejudice and three generated covers, each showing its page or percentage, and the PDFs shelf below" width="880">
  <br><sub><b>Home</b>: what you looked at last, with how far you got</sub>
</p>

## A closer look

<p align="center">
  <img src="docs/media/tabs.png" alt="Five document tabs along the top, Pride and Prejudice, Moby-Dick.md, two Haeckel plates (one open, with its zoom controls and an image navigation strip) and the print manual, named after its folder, 02_half_tone; Home is the first icon of the rail on the left" width="880">
  <br><sub><b>Tabs</b>: one per document, ⌘1–9 or Alt+1–9 to switch, a drop opens a new one</sub>
</p>

<p align="center">
  <img src="docs/media/tree.png" alt="The library panel beside a PDF page: favorites, two collections (Reference and Winter reading), then two watched folders (Classics and Print history) with nested subfolders, progress such as p. 48 / 146, 41 % and Finished at the right of each row, and the open document highlighted" width="880">
  <br><sub><b>The folder tree</b>: favorites, collections and your watched folders, how far you got in each file, the open one highlighted. Click opens or focuses a tab; ⌘-click or Ctrl-click opens it in the background</sub>
</p>

<p align="center">
  <img src="docs/media/split.png" alt="The window split in two: the print manual at page 48 in the left pane and Pride and Prejudice at 40 % in the right pane, each pane with its own tab row" width="880">
  <br><sub><b>Split view</b>: up to four panes, each with its own tabs, page and zoom. Split right with ⌘\ or Ctrl+\, or from a tab's menu</sub>
</p>

<p align="center">
  <img src="docs/media/brief.png" alt="A live brief named Welcome brief: a tip explaining that terminal agents push Markdown, charts, flow diagrams and SVGs with hmb brief, a flow diagram from Terminal / hmb over a local socket to Hold My Brief to Select or Box, and numbered steps for sending a selection or a boxed area back to an agent" width="720">
  <br><sub><b>Live briefs</b>: what a coding agent pushes with <code>hmb brief</code>, updated in place without touching your library</sub>
</p>

<table>
  <tr>
    <td align="center" valign="top" width="50%"><img src="docs/media/zoom.png" alt="A PDF page at 85% with the zoom menu open above the floating controls: a field to type a percentage, Zoom in, Zoom out, Fit page (checked), Fit width, Actual size, 50% and 200%"><br><sub><b>Zoom</b>: type a percentage, fit the page or the width, or go to actual size with Shift+0</sub></td>
    <td align="center" valign="top" width="50%"><img src="docs/media/hand-tool.png" alt="A Haeckel plate of corals zoomed to 50% in the compact window, filling it, with the hand tool switched on in the floating zoom controls"><br><sub><b>Zoom in</b>, then drag the page with the hand tool</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="docs/media/filmstrip.png" alt="A PDF page above a strip of page previews, the current page, 48, ringed, and a card over the progress bar previewing page 110, a half-tone portrait"><br><sub><b>Page previews</b>: a filmstrip under the page, and a preview of wherever you point on the progress bar</sub></td>
    <td align="center" valign="top"><img src="docs/media/appearance.png" alt="Settings open over a book, at Appearance: System, Light and Dark, seven theme discs in a row (Brief, Lilac, Birch, Graphite, Arctic, Blossom and Peony), ten glow discs (Aurora, Dusk, Nebula, Solar, Ember, Orchid, Glacier, Peach, Lagoon and Moss), a status line, accent swatches, page tones, Home's background pattern and its strength, a live text preview and the size, spacing and margin rows"><br><sub><b>Appearance</b>, in Settings: hover to preview, click to keep</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/shelf.png" alt="The Library tab showing a Classics collection as three shelves, Novels, Poetry and Science, with generated dithered covers in one colour per shelf, Pride and Prejudice with its real cover and a print manual's first page; Pride and Prejudice is selected, with its cover, author, collection and colours in the details column" width="880">
  <br><sub><b>Shelves</b>, with a generated cover for every book that lacks one. The Library tab is a double-click away in the tree</sub>
</p>

<p align="center">
  <img src="docs/media/intake.png" alt="The intake sheet over the Library tab, titled 5 new references: four generated dithered pink covers for Moby Dick, Middlemarch, Frankenstein and Dracula beside Pride and Prejudice with its real cover, under a Novels shelf header with a shelf menu, and New patterns and Keep all buttons" width="880">
  <br><sub><b>Intake</b>: review new arrivals; ↻ for another pattern</sub>
</p>

<p align="center">
  <img src="docs/media/themes.png" alt="The opening of Pride and Prejudice in the Brief, Lilac, Birch, Graphite, Arctic, Blossom and Peony themes" width="880">
  <br><sub><b>Seven themes</b>, light and dark. Brief is the default</sub>
</p>

<p align="center">
  <img src="docs/media/glow.png" alt="A page of the print manual in the ten glow themes: Aurora, Dusk, Nebula, Solar, Ember and Orchid (dark) in the first row, Glacier, Peach, Lagoon and Moss (light) in the second, each with soft colour glowing behind the toolbar and around the page" width="880">
  <br><sub><b>Ten glow themes</b>, each in its own mode, with soft colour behind the toolbar and around the page</sub>
</p>

## Private by design

- **Your files stay yours.** No account, no cloud, no analytics. It works offline.
- **AI is off unless you turn it on.** Your own key, kept in the keychain. Only your question and the
  text or page snapshots needed to answer it (capped at 8 inline images per request, with remote URLs
  refused) go to the provider you chose.
- **Agent control is strictly local (on by default).** The `hmb` bridge uses an owner-only (`0600`)
  Unix socket on macOS or a token-guarded `127.0.0.1` loopback listener on Windows. Turning it off in
  **Settings → Agent control** closes the socket at once and removes `control.json`.
- **Documents are never changed.** Reading positions and the library live in a small local data
  folder. Removing something from the library never deletes the file.
- **Nothing runs behind your back.** Scripts inside documents are blocked, books open in a sandbox,
  and web links open only when you click them.

## How it was made

Planned before it was built; every claim is backed by a test or a measurement.

```mermaid
flowchart LR
  R[Research<br><sub>compared existing readers</sub>] --> P[Requirements<br><sub>journeys + acceptance criteria</sub>]
  P --> D[Design<br><sub>design board + screenshot rounds</sub>]
  D --> B[Build<br><sub>Rust + Tauri, web UI</sub>]
  B --> T[Test<br><sub>unit, browser, native</sub>]
  T --> M[Measure<br><sub>performance + platform audit</sub>]
  M --> B
```

| Step | What it produced |
| --- | --- |
| **Research** | A [research brief](docs/floating-reader-research-2026-10-22.md) comparing Readest, Thorium, Koodo, SumatraPDF and PowerToys "Always on Top". |
| **Requirements** | A [product requirements document](docs/floating-reader-prd.md) with user journeys and testable acceptance criteria. |
| **Design** | Each change laid out on a design board, then refined in rounds against screenshots of the real app. Tests enforce an 11 px interface floor and AA contrast. |
| **Build** | A native Rust/Tauri shell for files, windows and saved state, plus a small web interface using PDF.js, foliate-js and markdown-it. The Windows app is a single ~7 MB executable. |
| **Test** | Unit tests, real-browser scenarios and native tests run on Windows and macOS in [CI](.github/workflows/ci.yml) for every change, including a smoke test that drives the real desktop app. |
| **Measure** | A [performance pass](docs/floating-reader-performance.md) that halved PDF time-to-first-page (248 → 128 ms) and made flipping back and forth through 120 pages 16× faster (2,000 → 122 ms). |

The [implementation status](docs/floating-reader-implementation.md) separates what is verified
from what isn't yet. Hold My Brief is a working release candidate, not a finished 1.0. Open items
such as screen-reader testing and very large files are listed there, not glossed over.

## Download

Get the newest version from the
[latest release](https://github.com/RVYNP/hold-my-brief/releases/latest). There's nothing to
sign up for.

| Your computer | File to download |
| --- | --- |
| **Windows** (64-bit) | `Hold-My-Brief-0.1.0-windows-x64-setup.exe` installs it just for you, no administrator needed. Prefer not to install? Unzip `Hold-My-Brief-0.1.0-windows-x64-portable.zip` anywhere and run **Hold My Brief.exe**. |
| **Mac** with Apple silicon (M1 or later) | `Hold-My-Brief-0.1.0-macos-arm64.dmg`. There's no version for Intel Macs yet. |

The version number in each file name changes with every release.

**Check your download first.** Before you open it, check where it came from and that it is
complete, in this order:

1. Run `gh attestation verify <file> --repo RVYNP/hold-my-brief` (needs the
   [GitHub CLI](https://cli.github.com)). It confirms which workflow built the file. v0.1.0 was
   published before attestations existed and has none.
2. Compare the file with `SHA256SUMS.txt` on the same page.

The checksum only proves the download is complete; the attestation proves which workflow built it.

**The first time you open it.** Hold My Brief isn't signed with a paid Apple or Microsoft developer
certificate yet, so your computer asks you to confirm once:

- **Windows:** if a blue "Windows protected your PC" screen appears, choose **More info**, then
  **Run anyway**.
- **Mac:** open the `.dmg` and drag Hold My Brief to Applications. The first time you open it, macOS
  says *"Apple could not verify 'Hold My Brief' is free of malware that may harm your Mac or
  compromise your privacy."* That's the standard message for any app that hasn't been through
  Apple's paid notarization service. It doesn't mean anything was found. To open it:
  - On macOS 15 (Sequoia) or later, click **Done**, open **System Settings › Privacy & Security**,
    scroll down, click **Open Anyway**, then confirm with your password or Touch ID.
  - On macOS 14 or earlier, Control-click (or right-click) the app, choose **Open**, then **Open**
    again.
  - Prefer Terminal? Once the attestation and the checksum check out (above), run
    `xattr -dr com.apple.quarantine "/Applications/Hold My Brief.app"` once.

**Let an AI assistant do it.** If you use an AI coding assistant, give it the
[agent setup instructions](docs/agent-setup.md). It will pick the right download, check it, install
it, and tell you what it did.

### Build it yourself

Developers can build from source with Node.js and Rust; the
[development guide](docs/development.md) covers Windows and macOS step by step.

```bash
npm ci
npm run desktop     # launches the app
npm run dev         # or try the interface in a browser
```

## Learn more

| | |
| --- | --- |
| [User guide](docs/user-guide.md) | Every feature, shortcut and setting in detail |
| [Agent control (`hmb` CLI & MCP)](docs/agent-control.md) · [Agent icons (Marker Kit)](docs/agent-icons.md) | Drive Hold My Brief from coding agents, push live briefs, and customise procedural agent icons |
| [Development guide](docs/development.md) | Build, test and package for Windows and macOS |
| [Requirements](docs/floating-reader-prd.md) · [Research](docs/floating-reader-research-2026-10-22.md) | Why it works the way it does |
| [Status](docs/floating-reader-implementation.md) · [Performance](docs/floating-reader-performance.md) · [macOS audit](docs/floating-reader-macos-and-performance-audit.md) | What's verified, what's measured, what's next |

## Credits

The look and theme system are inspired by [Tern](https://stencil.so/tern) by
[Stencil](https://stencil.so). Its quiet, airy styling, its light/dark design tokens and its theme
picker that previews on hover shaped Hold My Brief's Appearance panel. The Graphite theme follows
the default palette in [Tern's published theme tokens](https://docs.stencil.so/tern/styles/variables.html).
Thank you to the Stencil team.

Type is [Geist and Geist Serif](https://vercel.com/font) by Vercel and
[JetBrains Mono](https://www.jetbrains.com/lp/mono/) by JetBrains, bundled under the SIL Open Font
License 1.1 (`src/fonts/OFL-*.txt`).

The screenshots read public-domain documents: *The Half-Tone Process* (1895), a print manual
scanned by the [Internet Archive](https://archive.org/details/halftoneprocessp00verf_0), and
Jane Austen's *Pride and Prejudice*. Several shots also show two plates from Ernst
Haeckel's *Kunstformen der Natur* (1904), from [Wikimedia Commons](https://commons.wikimedia.org/).
Home, the tree and the shelf shot add generated covers for Markdown files named after public-domain
works (*Moby-Dick*, *Middlemarch*, *Frankenstein*, *Dracula*, *The Odyssey*, *Leaves of Grass*,
*The Origin of Species*, *Principia*, *Great Expectations*, *A Tale of Two Cities* and *Walden*),
each holding only an opening line. No in-copyright scans are committed to this
repository. `scripts/reshoot-media.mjs` regenerates every still, the hero included, from documents
you supply.

## License

[MIT](LICENSE). Third-party components keep their own licenses; see [THIRD_PARTY.md](THIRD_PARTY.md).
