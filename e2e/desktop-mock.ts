import type { Page } from '@playwright/test';

declare global {
  interface Window {
    __mockWindow: { width: number; height: number; pinned: boolean; locked: boolean };
    /** Delivers a native event (`control-request`, `file-changed`, …) to the reader's listeners. */
    __mockEmit: (event: string, payload: unknown) => void;
    /** Briefs `read_brief` answers with, by path (`hold-my-brief:brief/<id>`). */
    __mockBriefs: Record<string, { id: string; path: string; title: string; format: string; content: string; updatedAt: number }>;
    /** Library documents by id: `get_library` lists them, `open_library_document` and `read_document_bytes` answer for them. */
    __mockLibrary: Record<string, { name: string; format: string; text?: string; /** The file's bytes, for a format that is not text. */ bytes?: number[] }>;
    /** External OS files (not in Library yet) that `open_file` and `read_document_bytes` answer for. */
    __mockFiles: Record<string, { name: string; format: string; text?: string; bytes?: number[] }>;
    /** Every `control_reply` the reader sent, in order. */
    __mockReplies: { id: string; ok: boolean; result: unknown; error: string | null }[];
    /** Every session `save_tabs` was asked to write, in order. */
    __mockSessions: { tabs: { path: string }[]; active: number | null; layout?: unknown }[];
    /** Every `control_event` (what the user selected, read or sent) the reader recorded, in order. */
    __mockEvents: { type: string; [field: string]: unknown }[];
    /** The `paths` of every `prefetch_documents` call the reader made, in order. */
    __mockPrefetch: string[][];
    /** Every `control_area` (the PNG as byte values, and what says where on the page it is) the reader sent, in order. */
    /** The Marker Kit recipe JSON files assigned to agent kinds (`agent_icons`, `set_agent_icon`, `reset_agent_icon` keep them here) and the file `choose_agent_icon` hands over next (`null`: the dialog is cancelled; a string: that file's text; `{ error }`: the reason the native side refuses it). */
    __mockAgentIcons: Record<string, string>;
    __mockChosenIcon: { name: string; text: string } | { error: string } | null;
    __mockAreas: { png: number[]; meta: { paneId: string; path: string; title: string; page?: number; box: { x: number; y: number; w: number; h: number } } }[];
    /** Onboarding completion flag and installed CLI/skills in the desktop mock. */
    __mockOnboarding: { completed: boolean; cliInstalled: boolean; installedSkills: string[] };
  }
}

/** A saved session, as `get_state` returns it in `tabs`: the tabs in order, the shown one's index, and the split layout if any. */
export type MockSession = { tabs: { path: string; name: string; format: string }[]; active: number | null; layout?: unknown };

export type MockDesktopOptions = {
  control?: { enabled: boolean; running: boolean } | null;
  session?: MockSession | null;
  recents?: { path: string; name: string; format: string; lastOpened: number }[];
  onboardingCompleted?: boolean;
  pendingOpen?: string[];
  cliInstalled?: boolean;
};

/**
 * Makes the page believe it runs inside the desktop app: `isTauri()` is true and the few native commands the reader calls at startup and for
 * the window (state, pin, lock, presets) answer from a small in-page model, `window.__mockWindow`. `read_brief` answers from
 * `window.__mockBriefs`, the Library from `window.__mockLibrary`, `control_reply` is recorded in `window.__mockReplies`, `control_event` in `window.__mockEvents`, `control_area` in `window.__mockAreas`, `save_tabs` in
 * `window.__mockSessions`, `prefetch_documents` in `window.__mockPrefetch`, and `window.__mockEmit` delivers a native event. Like the native bridge, which forwards nothing before the reader
 * calls `control_ready`, events emitted earlier wait and are delivered then, so a test may emit right after `page.goto`. `control_status`
 * answers `null` (Agent control not reported) unless `control` says how the switch stands. `get_state` answers `session` as the saved tabs (none by default) and `recents`. Every other command, and every plugin call, answers
 * `null`. Call before `page.goto`.
 */
export async function mockDesktop(page: Page, { control = null, session = null, recents = [], onboardingCompleted = false, pendingOpen = [], cliInstalled = false }: MockDesktopOptions = {}) {
  await page.addInitScript(({ control, session, recents, onboardingCompleted, pendingOpen, cliInstalled }) => {
    const state = { width: 420, height: 620, pinned: false, locked: false };
    let controlState = control ? { ...control } : null;
    let pending = [...pendingOpen];
    const onboarding = { completed: onboardingCompleted, cliInstalled, installedSkills: [] as string[] };
    const mcpJson = JSON.stringify({ mcpServers: { 'hold-my-brief': { command: 'hmb', args: ['mcp'] } } }, null, 2);
    const agentStatus = () => ({
      cliInstalled: onboarding.cliInstalled,
      cliOnPath: onboarding.cliInstalled,
      cliPath: onboarding.cliInstalled ? '/Users/tester/.local/bin/hmb' : null,
      bundledCliPath: '/Applications/Hold My Brief.app/Contents/MacOS/hmb',
      canInstallCli: !onboarding.cliInstalled,
      mcpJson,
      agents: [
        { id: 'claude-code', name: 'Claude Code', detail: onboarding.installedSkills.includes('claude-code') ? '~/.claude/skills/hold-my-brief/SKILL.md' : '~/.claude/skills/', detected: true, status: onboarding.installedSkills.includes('claude-code') ? 'linked' : 'installable', actionLabel: onboarding.installedSkills.includes('claude-code') ? 'Skill linked' : 'Install skill' },
        { id: 'codex-omp', name: 'Codex / omp', detail: onboarding.installedSkills.includes('codex-omp') ? '~/.agents/skills/hold-my-brief/SKILL.md' : '~/.agents/skills/', detected: true, status: onboarding.installedSkills.includes('codex-omp') ? 'linked' : 'installable', actionLabel: onboarding.installedSkills.includes('codex-omp') ? 'Skill linked' : 'Install skill' },
        { id: 't3-code', name: 'T3 Code', detail: onboarding.cliInstalled ? 'hmb on PATH' : 'Needs hmb on PATH', detected: onboarding.cliInstalled, status: onboarding.cliInstalled ? 'ready' : 'mcp', actionLabel: onboarding.cliInstalled ? 'Ready' : 'Copy MCP JSON' },
        { id: 'cursor', name: 'Cursor / MCP', detail: 'hmb mcp (7 tools)', detected: false, status: 'mcp', actionLabel: 'Copy MCP JSON' },
      ],
    });
    let callbackId = 0, ready = false;
    const callbacks = new Map<number, (message: unknown) => void>(), listeners = new Map<string, number[]>();
    const presets: Record<string, [number, number]> = { compact: [420, 620], reading: [760, 900] };
    const held: [string, unknown][] = [];
    const deliver = (event: string, payload: unknown) => { for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, id, payload }); };
    const replies: Window['__mockReplies'] = [], briefs: Window['__mockBriefs'] = {}, sessions: Window['__mockSessions'] = [], events: Window['__mockEvents'] = [], areas: Window['__mockAreas'] = [];
    const library: Window['__mockLibrary'] = {}, files: Window['__mockFiles'] = {}, prefetched: Window['__mockPrefetch'] = [];
    const agentIcons: Window['__mockAgentIcons'] = {};
    Object.assign(window, { __mockAgentIcons: agentIcons, __mockChosenIcon: null });
    Object.assign(window, { isTauri: true, __mockLibrary: library, __mockFiles: files, __mockPrefetch: prefetched, __mockWindow: state, __mockReplies: replies, __mockBriefs: briefs, __mockSessions: sessions, __mockEvents: events, __mockAreas: areas, __mockOnboarding: onboarding });
    Object.assign(window, {
      __mockEmit: (event: string, payload: unknown) => { if (ready) deliver(event, payload); else held.push([event, payload]); },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
        transformCallback: (callback?: (message: unknown) => void) => { const id = ++callbackId; if (callback) callbacks.set(id, callback); return id; },
        unregisterCallback: (id: number) => { callbacks.delete(id); },
        convertFileSrc: (path: string) => path,
        invoke: async (command: string, args?: Record<string, unknown>) => {
          if (command === 'get_state') return { recents, window: { ...state }, tabs: session, onboardingCompleted: onboarding.completed };
          if (command === 'set_onboarding_completed') { onboarding.completed = Boolean(args?.completed); return null; }
          if (command === 'onboarding_agent_status') return agentStatus();
          if (command === 'onboarding_install_cli') { onboarding.cliInstalled = true; return agentStatus(); }
          if (command === 'onboarding_install_skill') { const agent = String(args?.agent ?? ''); if (!onboarding.installedSkills.includes(agent)) onboarding.installedSkills.push(agent); return agentStatus(); }
          if (command === 'get_library') return { documents: Object.entries(library).map(([path, doc]) => ({ path, name: doc.name, format: doc.format, lastOpened: 0, collectionIds: [], favorite: false, tags: [], notes: '' })), collections: [], roots: [], imports: [] };
          if (command === 'reading_progress') return {};
          if (command === 'open_file') { const p = String(args?.path ?? ''); const doc = files[p] ?? library[p]; if (!doc) return null; return { id: p, path: p, name: doc.name, format: doc.format }; }
          if (command === 'open_library_document') { const doc = library[String(args?.path)]; if (!doc) throw new Error('Item is no longer in the library.'); return { id: args?.path, path: args?.path, name: doc.name, format: doc.format }; }
          if (command === 'read_document_bytes') { const p = String(args?.path); const doc = files[p] ?? library[p]; return doc ? (doc.bytes ? new Uint8Array(doc.bytes) : new TextEncoder().encode(doc.text ?? '')).buffer : null; }
          if (command === 'pending_open') { const out = pending; pending = []; return out; }
          if (command === 'set_pin') { state.pinned = Boolean(args?.enabled); return { ...state }; }
          if (command === 'set_lock') { state.locked = Boolean(args?.enabled); return { ...state }; }
          if (command === 'set_preset') { [state.width, state.height] = presets[String(args?.preset ?? 'compact')]!; return { ...state }; }
          if (command === 'set_control_enabled') { const enabled = Boolean(args?.enabled); controlState = { enabled, running: enabled }; return { ...controlState, transport: 'unix', discoveryPath: '' }; }
          if (command === 'plugin:event|listen') { const event = String(args?.event), handler = Number(args?.handler); listeners.set(event, [...(listeners.get(event) ?? []), handler]); return handler; }
          if (command === 'read_brief') { const brief = briefs[String(args?.id)]; if (!brief) throw new Error('No such brief'); return brief; }
          if (command === 'control_reply') { replies.push(args as Window['__mockReplies'][number]); return null; }
          if (command === 'control_ready') { ready = true; for (const [event, payload] of held.splice(0)) deliver(event, payload); return null; }
          if (command === 'control_event') { events.push(args?.event as Window['__mockEvents'][number]); return null; }
          if (command === 'control_area') { areas.push(args as Window['__mockAreas'][number]); return null; }
          if (command === 'control_status') return controlState && { ...controlState, transport: 'unix', discoveryPath: '' };
          if (command === 'prefetch_documents') { prefetched.push(args?.paths as string[]); return null; }
          if (command === 'agent_icons') return { ...agentIcons };
          if (command === 'choose_agent_icon') { const chosen = window.__mockChosenIcon; window.__mockChosenIcon = null; if (chosen && 'error' in chosen) throw chosen.error; return chosen; }
          if (command === 'set_agent_icon') { agentIcons[String(args?.kind)] = String(args?.text); return null; }
          if (command === 'reset_agent_icon') { delete agentIcons[String(args?.kind)]; return null; }
          if (command === 'save_tabs') { sessions.push(args?.session as Window['__mockSessions'][number]); return null; }
          return null;
        },
      },
    });
  }, { control, session, recents, onboardingCompleted, pendingOpen, cliInstalled });
}
