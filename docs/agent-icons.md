# Agent icons: the Marker Kit recipe contract

Each kind of agent (`omp`, `claude`, `codex`, `cursor`, `gemini`, `copilot`, `amp`, `aider`, `opencode`, `cline`, `windsurf`, `droid`, `goose`, `other`, `unknown`) has a **procedural Canvas 2D marker** defined as a typed JSON *recipe* (`v: 1`). Built-in recipes live in `src/marker-kit/defaults.ts`, and users can customize per-agent colour, symbol, global visual effects, or import custom Marker Kit JSON recipes in **Settings → Agent control → Icons**.

Icons are rendered at **18, 20, 30 and 34 px** on the device pixel grid (Retina `dpr: 2` → `0.5 css px` cells) using the app's own dither maps (`src/procedural-cover.ts`: blue noise, Bayer 4, Bayer 8) and OKLCH palette derivation.

## The recipe file (`v: 1`)

```jsonc
{
  "v": 1,
  "name": "my-marker",
  "kind": "omp",
  "symbol": "π",
  "layers": [
    { "id": "palette", "type": "palette", "attrs": {} },
    { "id": "motion", "type": "motion", "attrs": { "preset": "snap" } },
    { "id": "card", "type": "card", "attrs": {} },
    { "id": "surface", "type": "surface", "attrs": { "foil": 1.15, "foilStyle": "holo", "foilScope": "all" } },
    { "id": "ring", "type": "ring", "attrs": { "form": "rosewindow", "fold": 3, "reach": 0.44 } },
    { "id": "face", "type": "face", "attrs": { "shape": "squircle", "radius": 0.5, "bevel": 0.6, "elevation": 0.55 } },
    { "id": "symbol", "type": "symbol", "attrs": { "fit": 0.66, "render": "vector" } }
  ]
}
```

| Rule | Value |
| --- | --- |
| Format | Marker Kit JSON (`v: 1`, `layers[]`), at most **512 KB** |
| Layers | Ordered draw stack (bottom to top): `palette`, `motion`, `card`, `surface`, `face` (required), `symbol`, plus any number of `ring` and `tails` layers |
| Singleton layers | At most one each of `palette`, `motion`, `card`, `surface`, `face`, `symbol` |
| Face silhouettes | `squircle` (rounded-box / circle at `radius: 0.5`), `diamond`, `hex`, `oct`, `pill`, `shield` with optional `bevel` and `elevation` cast shadow |
| Surface effects | `blue` / `bayer4` / `bayer8` dither, `glow`, `scanlines`, `trail`, and foil finishes (`sheen`, `holo`, `metallic`, `prism`, `glitter`) with `foilScope` (`face` / `all`), `foilIdle`, and `foilSparkle` |
| Validation | `src/marker-kit/recipe.ts` (`validate()`) checks types, ranges, enums, and `auto` nulls; `src-tauri/src/agent_icons.rs` repeats structural validation before saving |

## The four states

| State | Used when | Playback |
| --- | --- | --- |
| `idle` | the agent is connected and quiet | **loops** |
| `listening` | the agent waits for user input (`hmb events`) | **loops** |
| `acting` | the agent just changed the screen (`show`, `brief`, `goto`, …) | **once**, then settles to `listening` |
| `arriving` | the agent just appeared | **once**, then settles to `idle` |

- **Reduce Motion (`prefers-reduced-motion: reduce`):** Zero idle clock; icons render static held frames, and one-shots settle automatically after their state duration.
- **Effects off (Settings → Agent effects):** Draws only the solid face silhouette in `base` colour and the symbol, with zero animation timers.
- **Background pause:** The shared `requestAnimationFrame` clock pauses automatically when `document.hidden` is true, and freezes loops when the window is inactive.

## Colours and symbols

Default marks are derived in OKLCH to maintain `≥ 3:1` against the worst light/dark theme wash, and `symbol` automatically chooses white or `#14120f` by minimum contrast across the face tones (`target 4.5:1`, `floor 3:1`):

| Kind | Default symbol | Light mark | Dark mark |
| --- | --- | --- | --- |
| `omp` | `π` | `#17876f` teal | `#62d3b6` |
| `claude` (Claude Code) | `¶` | `#4e62cc` periwinkle | `#a3b0ff` |
| `codex` | `§` | `#b55f00` amber | `#e39842` |
| `cursor` | `†` | `#568131` moss | `#8dbb6a` |
| `gemini` (Gemini CLI) | `//` | `#a552b7` orchid | `#d489e5` |
| `copilot` (Copilot) | `‸` | `#806ca6` lavender | `#b39edc` |
| `amp` (Amp) | `&` | `#cb4a2a` vermilion | `#fa8467` |
| `aider` (Aider) | `±` | `#867700` olive | `#bcac49` |
| `opencode` (OpenCode) | `[` | `#7f7654` khaki | `#b4ab87` |
| `cline` (Cline) | `✓` | `#9d648a` mauve | `#d195bc` |
| `windsurf` (Windsurf) | `≈` | `#0080a9` cerulean | `#50b8e5` |
| `droid` (Droid) | `#` | `#a8635e` terracotta | `#de948e` |
| `goose` (Goose) | `ſ` | `#8460d2` violet | `#b396ff` |
| `other` | first letter of agent name | `#c2456b` rose | `#f77f9e` |
| `unknown` | `∴` | `#6a6c74` slate | `#a8aab3` |

## For developers

- `src/marker-kit/`: full recipe schema, validator, composer (`Marker`), all layer modules, and bundled defaults (`src/marker-kit/defaults.ts`).
- `src/agent-appearance.ts`: `agentIcon(agent, { size, state })` returns an `HTMLElement` with `setState(state)` and `destroy()`, backed by a single shared clock. Accepts `{ kind, name, terminal, pid, siblingIndex }`.
- `src-tauri/src/agent_icons.rs`: persists per-kind custom recipe JSON files under the app data folder and validates them before writing.
