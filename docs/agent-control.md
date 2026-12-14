# Controlling Hold My Brief from AI agents & the CLI (`hmb`)

Hold My Brief exposes a fast, local per-user control bridge so coding and research agents (Claude Code, Codex, Cursor, T3 Code, OpenCode, scripts) can use it as an always-on-top **visual sidecar** while you keep full manual GUI control.

## Why `hmb` is fast and cheap for agents

- **Zero idle token overhead:** Use the thin `hmb` CLI (or the compact 7-tool `hmb mcp` bridge) instead of loading dozens of tool schemas into every turn.
- **Single-call compound state:** Open a PDF, jump to page 14, highlight a match, split beside a Markdown spec, and pin on top in **one command**.
- **In-place live briefs:** `hmb brief --id plan` renders ephemeral Markdown, charts, flowcharts, and sanitized SVGs directly in a dedicated tab — updating that same tab in place without cluttering your Library or Recents, and without stealing keyboard focus.
- **Bidirectional context:** Browse a 300-page PDF in the GUI, select a paragraph, and let your terminal agent inspect it with `hmb status` / `hmb read --selection`.

## Security & privacy

- **Local only:** On macOS/Linux, Hold My Brief listens on an owner-only (`0600`) Unix domain socket in its app data folder. On Windows, it binds a loopback-only (`127.0.0.1`) raw NDJSON listener guarded by a per-session 256-bit random token. Browsers and remote hosts cannot reach it.
- **Agent icons:** each kind of agent (`omp`, `claude`, `codex`, `cursor`, `gemini`, `copilot`, `amp`, `aider`, `opencode`, `cline`, `windsurf`, `droid`, `goose`, `other`, `unknown`) has a colour, symbol, and procedural Marker Kit icon in the reader (bundled by default, or customized with a `v: 1` JSON recipe in **Settings → Agent control → Icons**). The file contract is [agent-icons.md](agent-icons.md).
- **Controllable in Settings:** Open **Settings → Agent control** (desktop app) to turn local CLI/agent control off or on at any time. Turning it off immediately closes the socket and removes `control.json`.
- **Safe visuals:** All inline SVGs and `.svg` files pass through a strict allow-list sanitizer (`<script>`, `<foreignObject>`, event handlers, and external URLs are stripped).

## Building the `hmb` CLI

```sh
cargo build --release --manifest-path src-tauri/Cargo.toml --bin hmb
# Optional: symlink onto your PATH
ln -sf "$(pwd)/src-tauri/target/release/hmb" /usr/local/bin/hmb
```

## CLI reference

```sh
# 1. Inspect current reader state (active tab, position, split panes, selection)
hmb status --json

# 2. Show a document, jump to a location, highlight a phrase, and split beside another file
hmb show spec.pdf --page 14 --find "token refresh" --beside docs/auth.md --pin

# 3. Auto-reload a file as an agent edits it on disk
hmb show docs/plan.md --watch

# Every `path` that `hmb status` reports can be passed back: a Library document's id
# (`folder:<root>:<relative path>`, `source:<repo>:<item>`) or a brief (`hold-my-brief:brief/<id>`) goes to `show`
# (and `--beside`) and `close` unchanged. A tab that is already open is shown in whichever pane holds it, not opened twice.
# Only relative file paths are made absolute. `goto` and `read` take the `paneId` that `show` or `status` reports.
hmb show "folder:485e41a8d1a72538:reports/source.pdf" --page 3
hmb close "folder:485e41a8d1a72538:reports/source.pdf"

# A split needs room: side by side, the reading area must be at least 728 px wide (two 360 px panes and the divider); stacked, 488 px tall.
# When the window cannot make the split, the document opens as a tab in the current pane and the reply
# says why in `splitRefused` (for example "The window is too narrow to split"); try `--split down` or widen the window.

# 4. Push or update an ephemeral visual brief in place (never added to Library/Recents)
hmb brief --id plan --title "Migration Plan" --split right <<'EOF'
# Migration Plan

> [!TIP]
> Re-running `hmb brief --id plan` updates this tab in place and keeps your scroll position.

```chart
{
  "type": "metrics",
  "title": "Benchmark",
  "items": [
    { "label": "Warm IPC", "value": "14 ms", "tone": "positive" },
    { "label": "Tool calls", "value": "1", "note": "compound show" }
  ]
}
```

```flow
direction: LR
Agent[hmb CLI] --NDJSON--> Socket(Local Socket) -> App[Hold My Brief]
```
EOF

# 5. Read what the user is looking at (or structured PDF blocks with bounding boxes)
hmb read --limit 4000
hmb read --selection
hmb read --boxes --page 14 --json

# 6. Render a PDF page or contact sheet for vision reading, and highlight regions or phrases live
hmb view --page 14 --grid --json
hmb view --sheet 1 9 --path spec.pdf --json
hmb point --match "token refresh" --note "Check expiry"
hmb point --box 0.12,0.34,0.45,0.06 --page 14 --note "Key figure"
hmb point --clear

# 7. Navigate, search, theme, or clean up
hmb goto 42 --path spec.pdf
hmb find "architecture" --show
hmb cmd --theme graphite --mode dark --pin
hmb close --briefs
```

### Reading, viewing, pointing, and navigating

- **`hmb read [--boxes] [--page N] [--limit N] [--selection] [--pane ID] [--json]`:** Reads plain text from the active viewport (default limit 8,000 characters, clamped 100–24,000) or just the user's highlighted text (`--selection`). Passing `--boxes` on a PDF returns structured text blocks for the current page (or `--page N`) with normalized `0..1` `[x, y, w, h]` bounding boxes: `{ path, title, format, label, page, imageOnly, ocr?, blocks }`. On macOS, scanned/image-only pages automatically fall back to on-device Apple Vision OCR (returned with `"ocr": true` and cached locally).
- **`hmb view [--page N | --sheet START [COUNT]] [--path FILE] [--expect FILE] [--pane ID] [--max-edge N] [--grid] [--json]`:** Renders a PDF page, image, or numbered multi-page contact sheet (`--sheet START [COUNT]`, 2–12 pages, default 9) to a local JPEG file under `<app cache dir>/doc-index/views/` (newest 24 kept) and returns `{ path, title, label, image, width, height, pages?, grid? }`. Pass `--max-edge N` (480–1600 px, default 1280) for single-page renders, or `--grid` to draw a faint `0.1`–`0.9` coordinate ruler for estimating boxes. Contiguous unrotated contact sheets are cached on disk and served directly from Rust without a webview round-trip (unless `--grid` is set).
- **`hmb point [--box X,Y,W,H | --boxes JSON | --block IDX | --match TEXT | --match-all TEXT] [--page N] [--path FILE] [--expect FILE] [--note TEXT] [--add] [--pane ID]`:** Jumps to text or a region and highlights it live with the agent's marker and optional `--note` callout; `hmb point --clear` removes active highlights (`{ "cleared": true }`).
  - `--match TEXT` finds, jumps to, and highlights a phrase in one call across PDFs (including scanned PDFs via macOS Apple Vision OCR), Markdown, TXT, and EPUB, using case-, whitespace-, and punctuation-tolerant matching (refined to a tight DOM `Range` box on native PDF text layers, Markdown, TXT, and EPUB). When `--page` is omitted on a PDF and the current page has no match, it searches the whole document.
  - `--match-all TEXT` highlights every matching block on the page (up to 12).
  - `--box X,Y,W,H` highlights a normalized `0..1` rectangle (repeatable for multiple boxes); `--boxes JSON` accepts a batch JSON array (up to 16 items) of `[x, y, w, h]` or `{ "box": [x, y, w, h], "note"?: "...", "page"?: N }`; `--block IDX` targets a 0-based block index from `hmb read --boxes`.
  - `--add` keeps existing highlights instead of replacing them. Returns `{ position, box, boxes?, count?, page?, block?, matchedText?, added?, note?, path, title }`.
- **`hmb goto <target> [--heading TEXT] [--path FILE] [--expect FILE] [--pane ID]`:** Jumps to a page number, source line, percentage, or `--heading` in the active pane (or `--pane`).
- **`--path FILE` and `--expect FILE`:** Supported on `goto`, `view`, and `point`. `--path` accepts a file path or library id and opens or switches to that document first if it is not already shown; `--expect` fails instead of acting if a different document is active.

## Wait for the user

The reader records what the user does, and `hmb events` returns it, waiting until something happens. Use it to let the user point at
something instead of describing it: show a brief, then wait for them to select a passage and send it.

```sh
hmb events --wait 60 --type send,selection    # block up to 60 s; print what the user sent or selected
hmb events --since 12 --json                  # everything after seq 12, as the reply JSON
hmb events --follow | while read -r e; do …; done   # one JSON line per event, forever
```

`hmb events [--since N] [--wait SECONDS] [--type a,b] [--limit N] [--follow] [--json]`:

| Flag | Meaning |
| --- | --- |
| `--since N` | Only events with `seq` greater than N (default 0: everything the app still holds). |
| `--wait SECONDS` | Without a matching event, wait up to this long (0–60, default 30). An empty list after the wait is not an error; the exit code is 0. |
| `--type a,b` | Only these types (repeatable): `selection`, `page`, `tab`, `send`, `area`. |
| `--limit N` | At most N events (default 50, at most 256). |
| `--follow` | Loop forever, passing each reply's `next` as the next call's `since`, and print each event as one JSON line (NDJSON) as it arrives. A wait of 0 is raised to 1 s here. Ends on Ctrl-C, when the reader of the pipe goes away, or when the app stops answering (exit 1). |
| `--json` | Print the reply (`{ "events": [...], "next": N }`) instead of one line per event. |

Without `--json`, each event is one line: `seq type place text…`, where `place` is the position label, title or path. A reply that
starts with `(older events were dropped)` had missed events (see `dropped` below). An `area` event is `seq area <title> p.<page> <w>×<h> <image path>` (no `p.<page>` for an image).

### Events

Every event has `seq` (starts at 1 and grows by one per event while the app runs), `at` (Unix ms), `type`, and these fields:

| `type` | Sent when | Fields |
| --- | --- | --- |
| `selection` | The user's text selection in a reading surface stopped changing for 600 ms, is not empty and differs from the last one reported | `paneId`, `path`, `title`, `where` (position label), `text` (at most 2000 characters) |
| `send` | The user ran **Send selection to agent** (palette, or Ctrl+Shift+Enter / ⌘⇧↩) | the same as `selection` |
| `page` | The active document's position label changed and stayed for 800 ms (not while a document loads or reloads) | `paneId`, `path`, `position`, `progress` (0–1, four decimals) |
| `tab` | A pane showed another tab, or a tab was closed | `action` (`shown` \| `closed`), `paneId`, `path`, `title`, `format`, `brief` (boolean) |
| `area` | The user ran **Send area to agent** (palette, or Ctrl+Shift+A / ⌘⇧A) and dragged a box over a PDF page or an image | `paneId`, `path`, `title`, `page` (1-based; the page under the box's centre; absent for an image), `box` (`x`, `y`, `w`, `h`: the part of the box over that page, as fractions 0–1 of the page's width and height, four decimals; for an image, of the image), `image` (absolute path of a PNG of the area), `width`, `height` (pixels of the PNG) |

Briefs have `path` `hold-my-brief:brief/<id>`. No document text other than the user's selection is ever in an event; strings are cut at 2000 characters.

#### Areas

**Send selection to agent** needs text to select. For a scanned PDF, a chart or an image the user can run **Send area to agent**
instead: a crosshair and a hint ("Drag a box to send · Esc to cancel") appear over the reading surface, they drag a box (smaller than
8 × 8 px, Esc, a click outside the pane, switching tabs or a change in the pane's size cancels it) and the reader sends a picture of exactly that box. It works on PDF pages and images, not on Markdown,
text or EPUB. Read the `image` file to see it.

- The PNG is cut from the page's own pixels (a PDF at the resolution it is drawn at, an image at its natural one) and is at most 2048 px on
  its longer side. A box across both pages of a two-page spread is one image; `page` is the page under its centre and `box` is the
  part of the box on that page. `box` is as the page is shown (after any rotation).
- The file is `<app local data>/agent-areas/<seq>.png`, readable by the user only. The app keeps the newest 20 and deletes older ones,
  and deletes the whole folder (and the event log) when **Settings → Agent control** is turned off or the app starts. Copy a file you
  want to keep. Nothing outside the reading surface is ever captured, and nothing is captured without the user's drag; an agent cannot
  trigger it (`hmb cmd` refuses it).
- A PNG over 8 MB, or bytes that are not a PNG, are refused. `hmb events --json` shows the same fields; `image` is the path to open.

### The `since` / `next` loop

A reply is `{ "events": [...], "next": N }`. `next` is the `seq` of the last event returned, or the latest `seq` when none matched, so
passing it back as `since` never repeats or skips an event:

```sh
next=0
while :; do
  reply=$(hmb events --since "$next" --wait 30 --type send --json) || break
  next=$(jq -r .next <<<"$reply")
  jq -c '.events[]' <<<"$reply" | while read -r e; do …; done
done
```

The app keeps the newest 256 events. If `since` is older than the oldest it still has, the reply also has `"dropped": true`: some events
were lost, so re-read the state with `hmb status` rather than assuming. If the app restarted, its `seq` starts again at 1; a `since`
larger than the latest `seq` returns `next` as the latest `seq`, which puts the loop back in step.

Events are kept in memory only, never written to disk (an `area` event's PNG is the one file, see Areas), and only while **Settings → Agent control** is on: turning it off drops the
log and the reader stops recording. `events` is answered by the app itself, so a waiting call never delays `show`, `brief` or `status`.

## Visual blocks supported in Markdown & briefs

Hold My Brief renders these natively using your active theme tokens (all 17 light, dark, and glow themes):

- **Callouts:** `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`
- **Charts (` ```chart `):** JSON object with `type`: `"hbar"` | `"bar"` | `"line"` | `"metrics"`, optional `title`, `subtitle`, `unit`, and `data: [{ label, value, highlight? }]` (or `items` for `metrics`).
- **Flowcharts (` ```flow `):** `direction: LR` or `TB`, optional `title: ...`, and chains like `A[Client] --HTTP--> B(Server) -> C[DB]` (`(...)` highlights a node with the theme accent).
- **Inline SVG (` ```svg `)** and **standalone `.svg` files:** Strictly sanitized, supporting Hold My Brief theme variables (`var(--fg)`, `var(--muted)`, `var(--accent)`, `var(--accent-ink)`, `var(--card)`, `var(--border)`).

## Who is asking

Every request carries `client: { kind, name, pid, terminal? }`, so the app can tell agents apart. `hmb` works it out itself by walking its own parent
processes (`/proc` on Linux, `libproc` and `sysctl` on macOS, a Toolhelp snapshot on Windows):

| `kind` | `name` | Recognised by |
| --- | --- | --- |
| `omp` | `omp` | `omp`, a `…/omp/versions/<version>` binary, or runtime running `omp` |
| `claude` | `Claude Code` | `claude`, `claude-code`, a `…/claude/versions/<version>` binary, or runtime running `claude` / `claude-code` |
| `codex` | `Codex` | `codex`, a `…/codex/versions/<version>` binary, or runtime running `codex` |
| `cursor` | `Cursor` | the `Cursor` application or `cursor-agent` (helper processes are ignored) |
| `gemini` | `Gemini CLI` | `gemini`, `gemini-cli`, a `…/gemini/versions/<version>` binary, or runtime running `gemini` / `gemini-cli` |
| `copilot` | `Copilot` | `copilot`, `copilot-agent`, or runtime running `copilot` |
| `amp` | `Amp` | `amp`, or runtime running `amp` |
| `aider` | `Aider` | `aider`, or runtime (`python`/`python3`) running `aider` |
| `opencode` | `OpenCode` | `opencode`, a `…/opencode/versions/<version>` binary, or runtime running `opencode` |
| `cline` | `Cline` | `cline`, or runtime running `cline` |
| `windsurf` | `Windsurf` | `windsurf`, or runtime running `windsurf` |
| `droid` | `Droid` | `droid`, or runtime running `droid` |
| `goose` | `Goose` | `goose`, a `…/goose/versions/<version>` binary, or runtime running `goose` |
| `other` | the nearest ancestor that is not a shell, for example `tmux` | no known agent above `hmb` |
| `unknown` | `unknown` | a client that sends no `client` (an older `hmb`) |

The nearest known ancestor wins, and `pid` is its process id. `terminal` names the terminal app above it (Terminal, iTerm2, Ghostty, Tern, WezTerm,
Windows Terminal) when there is one. `HMB_AGENT=<name>` overrides the detection for scripts and tests: any known name or alias (`omp`, `claude`/`claude-code`, `codex`, `cursor`, `gemini`/`gemini-cli`, `copilot`/`github-copilot`, `amp`/`ampcode`, `aider`, `opencode`/`open-code`, `cline`, `windsurf`, `droid`/`factory`/`factory-droid`, `goose`)
picks that kind, and any other name is reported as `kind: "other"`. On Windows `hmb` sees program names but not arguments, so a script run by `node.exe` is
reported as `node`. `hmb mcp` works it out once at startup; its parent is the agent.

This is for display, not security: the socket is already owner-only, so the app believes what it is told.

The app keeps one entry per agent (kind and pid): `kind, name, terminal, firstSeen, lastRequest, lastAction { method, title, path, at }` and `listening`.
`lastAction` is set only by requests that change the screen: `show`, `brief`, `goto`, `find` with `--show`, `close`, `cmd` with a command.
`listening` is true while an `events` call from the agent is waiting, and for 5 s around a `hmb events --follow` round. An entry is dropped
once its process is gone or it made no request for 10 minutes, unless it is listening.

```sh
hmb agents          # one line per agent, newest request first: name pid terminal listening|idle last: method title
hmb agents --json   # { "agents": [ { "kind": "omp", "name": "omp", "pid": 4242, "terminal": "Ghostty", "firstSeen": …, "lastRequest": …, "lastAction": {…}, "listening": true } ] }
```

`hmb status --json` and the MCP `hmb_status` result carry the same list as `agents`. The reader window receives every change as the native event
`control-agents` (the full list) and each applied screen-changing request as `control-agent-action` (`{ agent, method, path, target }`). Nothing draws
either yet.

## Compact MCP server (`hmb mcp`)

For MCP-only clients, point your client at `hmb mcp` (stdio). It exposes **7 coarse tools** (`hmb_brief`, `hmb_show`, `hmb_status`, `hmb_read`, `hmb_events`, `hmb_view`, `hmb_point`) to keep prompt token overhead minimal. `hmb_view` renders a PDF page, image, or 2–12 page contact sheet to a local JPEG (with optional `grid: true` ruler), and `hmb_point` jumps to and highlights a phrase (`match` / `matchAll`), block index (`block`), or normalized region (`box` / `boxes`, or `clear: true`). `hmb_events` takes `since`, `wait` (seconds, at most 30) and `types`, and returns the same `{ "events": [...], "next": N }` reply as `hmb events --json`; the MCP server answers one request at a time, so a waiting `hmb_events` call holds the others until it returns.

```json
{
  "mcpServers": {
    "hold-my-brief": {
      "command": "hmb",
      "args": ["mcp"]
    }
  }
}
```

## Agent skill (`skills/hold-my-brief/SKILL.md`)

The repository ships an [Agent Skills](https://agentskills.io) skill that teaches agents when and how to use `hmb`:
[`skills/hold-my-brief/SKILL.md`](../skills/hold-my-brief/SKILL.md). Link or copy its folder into the skill directory your agent reads:

```sh
ln -s "$(pwd)/skills/hold-my-brief" ~/.claude/skills/hold-my-brief   # Claude Code
ln -s "$(pwd)/skills/hold-my-brief" ~/.agents/skills/hold-my-brief   # Codex, omp and other Agent Skills readers
```
