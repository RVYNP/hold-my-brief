# Hold My Brief

A small reading window that stays on top of your work and reopens on the page you left. PDF, EPUB, Markdown, text and images, on Windows and macOS.

**[Download for Windows or Mac](#download)** · [How it was made](#how-it-was-made) · [User guide](docs/user-guide.md) · [Portfolio](https://rpayton.xyz)

Design, brief and direction: [Ruby Payton](https://rpayton.xyz). Code: AI coding agents, through a review loop I ran. They built everything I asked for, and more than I should have; [how, and what that taught me](#how-it-was-made).

<p align="center">
  <img src="docs/media/pinned.png" alt="Hold My Brief at actual size, 420 by 620, over the right edge of a code editor on a Mac desktop, showing printed page 44 of an 1895 print manual" width="838">
  <br><sub><b>Actual size</b>: 420 × 620, on top of your work</sub>
</p>

## What it does

- **Stays where you put it.** Keep on top and Lock size, in Settings.
- **Remembers your place.** Reopen a file next week, even renamed or moved, and you're on the same page.
- **Reads what you read.** Faithful PDF pages, reflowing EPUB books, Markdown, text and images.

It also grew a folder library, split panes, live briefs from coding agents ([`hmb`](docs/agent-control.md), on by default, off in Settings › Agent control) and an optional assistant; see [How it was made](#how-it-was-made).

## How it was made

I wrote the brief and directed the build; AI coding agents wrote the code. Every change went through one loop.

```mermaid
flowchart LR
  B["Brief<br>(me)"] --> W[Work order]
  W --> P["Pull request<br>(agent)"]
  P --> R["Review + tests<br>(agent + CI, Windows and macOS)"]
  R --> M["Merge<br>(loop, all checks green)"]
  M --> W
  classDef me fill:#fff,stroke:#1a1815,stroke-width:1.5px,color:#1a1815
  classDef step fill:#fff,stroke:#c9c4ba,color:#1a1815
  class B me
  class W,P,R,M step
```

| Step | Proof |
| --- | --- |
| **Brief** | A [research brief](docs/floating-reader-research-2026-10-22.md) comparing five readers, then [requirements](docs/floating-reader-prd.md) with user journeys and testable acceptance criteria. |
| **Loop** | Agents took one work order each, opened a pull request, and merged only after review and tests on Windows and macOS: [140 merged pull requests](https://github.com/RVYNP/hold-my-brief/pulls?q=is%3Apr+is%3Amerged+-author%3Aapp%2Fdependabot+merged%3A%3C%3D2026-12-13), 3 November to 13 December 2026. Of the 454 commits on `main` up to `641f92d`, 258 are by the loop, 190 are mine (156 as RVYNP, 34 from my Mac) from agent sessions I ran by hand, and 6 are Dependabot (`git shortlog -sn --no-merges 641f92d`). |
| **Floors** | Rules written as tests held through every change: AA contrast in every theme and an 11 px floor for interface text. Over 1,000 unit and browser tests run in [CI](.github/workflows/ci.yml). |
| **Measure** | A [performance pass](docs/floating-reader-performance.md) halved the time to the first PDF page (248 → 128 ms) and made flipping through 120 pages 16× faster (2,000 → 122 ms). |
| **Status** | A working release candidate, not a 1.0. On macOS, keep-on-top stacking, VoiceOver, the `.dmg` and first-open approval on a fresh account are still unverified; the [implementation status](docs/floating-reader-implementation.md) lists what is verified and what isn't. |

### Drift

The requirements' document model was ["One reader window and one active document, plus recent files"](https://github.com/RVYNP/hold-my-brief/blob/main/docs/floating-reader-prd.md?plain=1#L22), proposed "to keep the initial product small". The agents never said no: tabs, a library, split panes, seventeen themes and an assistant followed. Since 17 November the loop takes fixes only ([#108](https://github.com/RVYNP/hold-my-brief/pull/108)), except agent control, which I exempted ([#122](https://github.com/RVYNP/hold-my-brief/pull/122)) and kept growing ([#149](https://github.com/RVYNP/hold-my-brief/pull/149), [#152](https://github.com/RVYNP/hold-my-brief/pull/152)). The redesign goes back toward the one window.

<p align="center">
  <img src="docs/media/drift.png" alt="In front, at actual size: Hold My Brief reading its own requirements, the Document model row outlined: “One reader window and one active document, plus recent files”, proposed to keep the initial product small. Behind it, the app as built: a library panel beside two documents in tabs, split into two panes" width="838">
  <br><sub><b>Proposed, and built</b>: one window and one document, then a library, tabs and panes</sub>
</p>

**Agents made production nearly free. They didn't decide what to leave out.** That's still the job, and next time it's the part I do first.

## Private by design

No account, no cloud, no analytics; it works offline. Documents are never changed, and removing something from the library never deletes the file. The assistant is off until you add your own key, and the agent bridge is a local socket only you can reach. [More](docs/user-guide.md#privacy-and-safety).

## Download

Get the newest version from the
[latest release](https://github.com/RVYNP/hold-my-brief/releases/latest). There's nothing to
sign up for.

> [!NOTE]
> The latest release, 0.1.0 (4 November 2026), predates most of what is described here: tabs, Home, the folder tree and
> shelves, split panes, the assistant and agent control came after it. Until the next release, [build it yourself](#build-it-yourself) for the current app.

| Your computer | File to download |
| --- | --- |
| **Windows** (64-bit) | `Hold-My-Brief-0.1.0-windows-x64-setup.exe` installs it just for you, no administrator needed. Prefer not to install? Unzip `Hold-My-Brief-0.1.0-windows-x64-portable.zip` anywhere and run **Hold My Brief.exe**. |
| **Mac** with Apple silicon (M1 or later) | `Hold-My-Brief-0.1.0-macos-arm64.dmg`. There's no version for Intel Macs yet. |

The version number in each file name changes with every release.

<details>
<summary><b>Check your download first</b></summary>

**Check your download first.** Before you open it, check where it came from and that it is
complete, in this order:

1. Run `gh attestation verify <file> --repo RVYNP/hold-my-brief` (needs the
   [GitHub CLI](https://cli.github.com)). It confirms which workflow built the file. v0.1.0 was
   published before attestations existed and has none.
2. Compare the file with `SHA256SUMS.txt` on the same page.

The checksum only proves the download is complete; the attestation proves which workflow built it.

</details>

<details>
<summary><b>The first time you open it</b> (unsigned builds)</summary>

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

</details>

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

The pictures read two public-domain works, *The Half-Tone Process* (1895), a print manual scanned by the
[Internet Archive](https://archive.org/details/halftoneprocessp00verf_0), and Jane Austen's *Pride and Prejudice*, and this
repository's own requirements. No in-copyright scans are committed to this repository. Every window is the app's own interface, captured in WebKit on
a Mac; the desk and editor around the pinned window are drawn, and the editor shows this repository's own `src/style.css`.
`scripts/reshoot-media.mjs` retakes both pictures.

## License

[MIT](LICENSE). Third-party components keep their own licenses; see [THIRD_PARTY.md](THIRD_PARTY.md).
