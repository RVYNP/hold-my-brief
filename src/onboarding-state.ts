import type { Library, LibraryDocument } from './catalog-types';

export type OnboardingStep = 'library' | 'agents' | 'look';
export type AgentArrival = 'edge' | 'spotlight' | 'icon';
export type AgentPlace = 'move' | 'ask';

export type AgentEntry = {
  id: string;
  name: string;
  detail: string;
  detected: boolean;
  status: 'linked' | 'ready' | 'installable' | 'mcp';
  actionLabel: string;
};

export type AgentSetupStatus = {
  cliInstalled: boolean;
  cliPath: string | null;
  bundledCliPath: string | null;
  canInstallCli: boolean;
  mcpJson: string;
  agents: AgentEntry[];
};

export type AgentPreferences = {
  arrival: AgentArrival;
  place: AgentPlace;
};

export type FolderSummary = {
  id: string;
  name: string;
  path: string;
  documents: number;
  shelves: number;
  breakdown: string;
};

export type LibraryOverview = {
  folders: FolderSummary[];
  totalDocuments: number;
  totalShelves: number;
  previewDocs: LibraryDocument[];
};

export const ONBOARDING_STEPS: readonly { id: OnboardingStep; label: string }[] = [
  { id: 'library', label: 'Library' },
  { id: 'agents', label: 'Agents' },
  { id: 'look', label: 'Look' },
];

const doneKey = 'hold-my-brief:onboarding-done';
const noticeKey = 'hold-my-brief:setup-notice-dismissed';
const prefsKey = 'hold-my-brief:agent-preferences';
const intakeKey = 'hold-my-brief:intake-enabled';

export const defaultAgentPreferences: AgentPreferences = { arrival: 'edge', place: 'move' };

export function readOnboardingDone(): boolean {
  try { return localStorage.getItem(doneKey) === 'true'; } catch { return false; }
}

export function writeOnboardingDone(done: boolean): void {
  try { localStorage.setItem(doneKey, done ? 'true' : 'false'); } catch { /* Optional preference. */ }
}

export function readSetupNoticeDismissed(): boolean {
  try { return localStorage.getItem(noticeKey) === 'true'; } catch { return false; }
}

export function writeSetupNoticeDismissed(dismissed: boolean): void {
  try { localStorage.setItem(noticeKey, dismissed ? 'true' : 'false'); } catch { /* Optional preference. */ }
}

export function readIntakeEnabled(): boolean {
  try { return localStorage.getItem(intakeKey) !== 'false'; } catch { return true; }
}

export function writeIntakeEnabled(enabled: boolean): void {
  try { localStorage.setItem(intakeKey, enabled ? 'true' : 'false'); } catch { /* Optional preference. */ }
}

export function readAgentPreferences(): AgentPreferences {
  try {
    const raw = JSON.parse(localStorage.getItem(prefsKey) ?? 'null') as Partial<AgentPreferences> | null;
    const arrival: AgentArrival = raw?.arrival === 'spotlight' || raw?.arrival === 'icon' ? raw.arrival : 'edge';
    const place: AgentPlace = raw?.place === 'ask' ? 'ask' : 'move';
    return { arrival, place };
  } catch {
    return { ...defaultAgentPreferences };
  }
}

export function writeAgentPreferences(next: AgentPreferences): void {
  try { localStorage.setItem(prefsKey, JSON.stringify(next)); } catch { /* Optional preference. */ }
}

/** Entry B: show the quiet non-blocking setup notice only when a first-time user lands directly on a document/brief. */
export function shouldShowSetupNotice(input: {
  completed: boolean;
  noticeDismissed: boolean;
  hasLibraryOrRecents: boolean;
  openedDocumentOnLaunch: boolean;
}): boolean {
  return !input.completed && !input.noticeDismissed && !input.hasLibraryOrRecents && input.openedDocumentOnLaunch;
}

const formatOrder = ['pdf', 'epub', 'md', 'txt'] as const;
const formatNames: Record<string, string> = { pdf: 'PDF', epub: 'EPUB', md: 'MD', txt: 'TXT' };

function formatBreakdown(docs: readonly LibraryDocument[]): string {
  const counts = new Map<string, number>();
  for (const doc of docs) {
    const raw = doc.format.toLowerCase();
    const key = raw === 'markdown' ? 'md' : formatNames[raw] ? raw : 'img';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const parts: string[] = [];
  for (const key of formatOrder) {
    const n = counts.get(key);
    if (n) parts.push(`${n} ${formatNames[key]}`);
  }
  const imgs = counts.get('img');
  if (imgs) parts.push(`${imgs} IMG`);
  return parts.join(' · ') || 'Empty';
}

/** Summarizes connected watched folders and picks up to 5 sample documents for the live cover strip. */
export function summarizeLibrary(library: Library): LibraryOverview {
  const folders: FolderSummary[] = library.roots.map(root => {
    const docs = library.documents.filter(doc => doc.source?.rootId === root.id || doc.source?.sourceId === root.id);
    const rootCollectionId = `${root.id}:collection`;
    const subShelves = library.collections.filter(c => c.sourceId === root.id && c.id !== rootCollectionId && !c.removed).length;
    const shelves = Math.max(docs.length ? 1 : 0, subShelves);
    return {
      id: root.id,
      name: root.name,
      path: root.path ?? root.name,
      documents: docs.length,
      shelves,
      breakdown: formatBreakdown(docs),
    };
  });
  const totalShelves = folders.reduce((sum, folder) => sum + folder.shelves, 0);
  const previewDocs = library.documents.slice(0, 5);
  return {
    folders,
    totalDocuments: library.documents.length,
    totalShelves,
    previewDocs,
  };
}

/** Fallback agent status for the browser preview (when native detection is unavailable). */
export const browserAgentStatus: AgentSetupStatus = {
  cliInstalled: false,
  cliPath: null,
  bundledCliPath: null,
  canInstallCli: false,
  mcpJson: JSON.stringify({ mcpServers: { 'hold-my-brief': { command: 'hmb', args: ['mcp'] } } }, null, 2),
  agents: [
    { id: 'claude-code', name: 'Claude Code', detail: '~/.claude/skills/', detected: false, status: 'installable', actionLabel: 'Install skill' },
    { id: 'codex-omp', name: 'Codex / omp', detail: '~/.agents/skills/', detected: false, status: 'installable', actionLabel: 'Install skill' },
    { id: 't3-code', name: 'T3 Code', detail: 'hmb on PATH', detected: false, status: 'mcp', actionLabel: 'Copy MCP JSON' },
    { id: 'cursor', name: 'Cursor / MCP', detail: 'hmb mcp (5 tools)', detected: false, status: 'mcp', actionLabel: 'Copy MCP JSON' },
  ],
};

export const SAMPLE_BRIEF_ID = 'welcome';
export const SAMPLE_BRIEF_TITLE = 'Welcome brief';
export const SAMPLE_BRIEF_MARKDOWN = `# Welcome to Hold My Brief

> [!TIP]
> This is an **ephemeral live brief**. Terminal agents can push Markdown, charts, flow diagrams, and SVGs here with \`hmb brief --id <topic>\` — updating in place without cluttering your Library or stealing keyboard focus.

\`\`\`flow
direction: LR
Agent[Terminal / hmb] --local socket--> App(Hold My Brief) -> You[Select or Box]
\`\`\`

## Try the two-way loop

1. **Highlight this sentence** and press **⌘⇧↵** (*Ctrl+Shift+Enter* on Windows) to send your selection straight back to an agent waiting on \`hmb events\`.
2. On a **PDF page or image**, press **⌘⇧A** (*Ctrl+Shift+A*) and drag a box over a chart or scan to send a crisp PNG crop.
3. Press **⌘K** (*Ctrl+K*) anytime to jump to a page, search, switch themes, or re-open **Setup guide…**.

\`\`\`chart
{
  "type": "metrics",
  "title": "Workspace at a glance",
  "items": [
    { "label": "Local bridge", "value": "hmb", "tone": "positive", "note": "private per-user socket" },
    { "label": "Files copied", "value": "0", "note": "folders stay in place" },
    { "label": "Cloud / telemetry", "value": "None", "note": "offline by default" }
  ]
}
\`\`\`
`;
