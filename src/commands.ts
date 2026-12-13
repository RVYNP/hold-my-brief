/**
 * The reader's command surface, as one list.
 *
 * Before this module the same actions were named in three places: the static markup in
 * `main.ts`, the `data-action` dispatch chain, and the `keydown` handler that duplicated a
 * subset of them with hard-coded key checks. Adding a command meant touching all three and
 * hoping they stayed in step. This catalog is the single source of truth for *what a command
 * is called, what searches for it, and which shortcut reaches it*; `main.ts` owns what each
 * one actually does.
 *
 * The module is deliberately free of DOM and reader state so it can be unit-tested, and so
 * the palette and the shortcut reference dialog can both be generated from it.
 */
import { MAX_PANES, MIN_PANE_WIDTH, MIN_SPLIT_WINDOW, SPLIT_HEIGHT, SPLIT_WIDTH } from './layout';
import type { Format } from './types';

export type CommandGroup = 'File' | 'Navigate' | 'View' | 'Window' | 'Reading' | 'Data';

export type Command = {
  /** Stable identifier, matching a handler branch in `main.ts`. */
  id: string;
  /** Short label shown in the palette and the menu. */
  label: string;
  /** Grouping heading in the palette. */
  group: CommandGroup;
  /** Extra words that should match this command but are not worth showing. */
  keywords?: readonly string[];
  /** Human-readable shortcut, shown right-aligned. Display only; matching lives in SHORTCUTS. */
  shortcut?: string;
  /** True when the command needs a document open. */
  requiresDocument?: boolean;
  /** Formats the command applies to; absent means every format. A document of another format cannot run it. */
  formats?: readonly Format[];
  /** True when the command needs the desktop app (native IPC). */
  requiresDesktop?: boolean;
  /** True when the command hands the user's selection to an agent: Agent control must be on and some text selected. */
  needsAgent?: boolean;
  /** What a `needsAgent` command hands over: the selected text (the default) or a box dragged over a page (`area`, which needs a reader that can capture one). */
  agentTarget?: 'area';
  /** `right` and `down`: splits a pane (the window needs room, fewer than four panes and, once split, a pane with a second tab); `on`: the window must be split; `two`: it must have exactly two panes. */
  split?: 'right' | 'down' | 'on' | 'two';
};

/** Display order of the groups. */
const GROUP_ORDER: readonly CommandGroup[] = ['File', 'Navigate', 'View', 'Window', 'Reading', 'Data'];

/**
 * Ordering here is the palette's ordering for an empty query: the actions reached most often
 * come first inside each group, and groups read File → Navigate → View → Window → Reading → Data.
 */
export const COMMANDS: readonly Command[] = [
  { id: 'open', label: 'Open file…', group: 'File', keywords: ['load', 'recent'], shortcut: 'Ctrl O' },
  { id: 'new-tab', label: 'New tab…', group: 'File', keywords: ['open', 'document', 'tabs'], shortcut: 'Ctrl T' },
  { id: 'close-tab', label: 'Close tab', group: 'File', keywords: ['tabs', 'document', 'shut'], shortcut: 'Ctrl W' },
  { id: 'next-tab', label: 'Next tab', group: 'File', keywords: ['tabs', 'switch', 'right'], shortcut: 'Ctrl Tab' },
  { id: 'previous-tab', label: 'Previous tab', group: 'File', keywords: ['tabs', 'switch', 'left'], shortcut: 'Ctrl Shift Tab' },
  { id: 'split-right', label: 'Split right', group: 'File', keywords: ['side by side', 'two documents', 'panes', 'divide', 'tabs', 'tile'], shortcut: 'Ctrl \\', requiresDocument: true, split: 'right' },
  { id: 'split-down', label: 'Split down', group: 'File', keywords: ['above and below', 'two documents', 'panes', 'divide', 'tabs', 'tile', 'stack'], shortcut: 'Ctrl Shift \\', requiresDocument: true, split: 'down' },
  { id: 'move-tab-side', label: 'Move tab to the other side', group: 'File', keywords: ['split', 'pane', 'left', 'right', 'tabs'], requiresDocument: true, split: 'two' },
  { id: 'close-pane', label: 'Close pane', group: 'File', keywords: ['merge', 'panes', 'split', 'tabs', 'remove'], split: 'on' },
  { id: 'close-split', label: 'Close the split', group: 'File', keywords: ['merge', 'one pane', 'panes', 'unsplit', 'tabs'], split: 'on' },
  { id: 'library', label: 'Toggle document library', group: 'File', keywords: ['sidebar', 'books', 'collection'], shortcut: 'Ctrl B' },
  { id: 'library-search', label: 'Search the library', group: 'File', keywords: ['find', 'filter', 'folders', 'documents', 'tree', 'sidebar'], shortcut: 'Ctrl Shift F' },
  { id: 'library-side', label: 'Move library to other side', group: 'File', keywords: ['dock', 'rail', 'sidebar', 'left', 'right', 'lock'] },
  { id: 'library-board', label: 'Open Library tab', group: 'File', keywords: ['library', 'board', 'grid', 'browse', 'collection'] },
  { id: 'find', label: 'Find in document…', group: 'Navigate', keywords: ['search', 'text', 'grep', 'locate'], shortcut: 'Ctrl F', requiresDocument: true },
  { id: 'goto', label: 'Go to location…', group: 'Navigate', keywords: ['jump', 'page', 'line', 'percentage'], shortcut: 'Ctrl G', requiresDocument: true },
  { id: 'outline', label: 'Contents', group: 'Navigate', keywords: ['toc', 'chapters', 'outline'], requiresDocument: true },
  { id: 'back', label: 'Back after jump', group: 'Navigate', keywords: ['history', 'return', 'previous location'], shortcut: 'Alt ←', requiresDocument: true },
  { id: 'start', label: 'First location', group: 'Navigate', keywords: ['beginning', 'home', 'top'], requiresDocument: true },
  { id: 'end', label: 'Last location', group: 'Navigate', keywords: ['finish', 'bottom'], requiresDocument: true },
  { id: 'screen-previous', label: 'Previous screen', group: 'Navigate', keywords: ['scroll up'], shortcut: 'Shift Space', requiresDocument: true },
  { id: 'screen-next', label: 'Next screen', group: 'Navigate', keywords: ['scroll down'], shortcut: 'Space', requiresDocument: true },
  { id: 'fit-page', label: 'Fit page', group: 'View', keywords: ['zoom', 'whole page'], shortcut: 'Ctrl 0', requiresDocument: true },
  { id: 'fit-width', label: 'Fit width', group: 'View', keywords: ['zoom', 'wide'], shortcut: 'Ctrl 2', requiresDocument: true },
  { id: 'actual-size', label: 'Actual size (100%)', group: 'View', keywords: ['zoom', '100', 'real size', 'original'], shortcut: 'Shift 0', requiresDocument: true },
  { id: 'rotate', label: 'Rotate page 90°', group: 'View', keywords: ['orientation', 'landscape', 'sideways'], requiresDocument: true },
  { id: 'spread', label: 'Two-page spread', group: 'View', keywords: ['facing', 'dual', 'pair'], shortcut: 'Ctrl 3', requiresDocument: true },
  { id: 'cover', label: 'Cover page alone', group: 'View', keywords: ['spread', 'first page'], requiresDocument: true },
  { id: 'pages-view', label: 'Pages view', group: 'View', keywords: ['paginated', 'flip', 'page turn', 'columns', 'reading view'], requiresDocument: true, formats: ['epub'] },
  { id: 'scroll-view', label: 'Scroll view', group: 'View', keywords: ['scrolled', 'continuous', 'vertical', 'code', 'reading view'], requiresDocument: true, formats: ['epub'] },
  { id: 'page-strip', label: 'Page previews', group: 'View', keywords: ['thumbnails', 'filmstrip', 'next pages'], shortcut: 'Ctrl 4', requiresDocument: true, formats: ['pdf'] },
  { id: 'smaller', label: 'Smaller text / zoom out', group: 'View', keywords: ['decrease', 'reduce', 'small'], shortcut: 'Ctrl −', requiresDocument: true },
  { id: 'larger', label: 'Larger text / zoom in', group: 'View', keywords: ['increase', 'grow', 'big'], shortcut: 'Ctrl +', requiresDocument: true },
  { id: 'appearance', label: 'Appearance and text…', group: 'View', keywords: ['dark', 'light', 'theme', 'colour', 'color', 'palette'] },
  { id: 'type', label: 'Text size & spacing…', group: 'Reading', keywords: ['typography', 'font', 'size', 'line', 'margin', 'spacing', 'wrap'], requiresDocument: true },
  { id: 'assistant', label: 'AI assistant…', group: 'Reading', keywords: ['ai', 'ask', 'claude', 'chat', 'question', 'api key', 'anthropic'], requiresDesktop: true },
  { id: 'send-to-agent', label: 'Send selection to agent', group: 'Reading', keywords: ['hmb', 'events', 'terminal', 'cli', 'share', 'selected text', 'agent control'], shortcut: 'Ctrl Shift Enter', requiresDesktop: true, needsAgent: true },
  { id: 'send-area-to-agent', label: 'Send area to agent', group: 'Reading', keywords: ['hmb', 'events', 'terminal', 'cli', 'share', 'screenshot', 'crop', 'box', 'drag', 'region', 'image', 'agent control'], shortcut: 'Ctrl Shift A', requiresDesktop: true, needsAgent: true, agentTarget: 'area' },
  { id: 'pin', label: 'Toggle pin (always on top)', group: 'Window', keywords: ['float', 'above', 'sticky'], shortcut: 'Ctrl Shift T', requiresDesktop: true },
  { id: 'lock', label: 'Toggle size lock', group: 'Window', keywords: ['resize', 'resizable', 'fixed size'], shortcut: 'Ctrl Shift L', requiresDesktop: true },
  { id: 'compact', label: 'Compact window', group: 'Window', keywords: ['small', 'shrink'], requiresDesktop: true },
  { id: 'reading', label: 'Reading window', group: 'Window', keywords: ['large', 'grow'], requiresDesktop: true },
  { id: 'setup', label: 'Setup guide…', group: 'Window', keywords: ['onboarding', 'welcome', 'folders', 'agents', 'hmb', 'cli', 'skills'] },
  { id: 'shortcuts', label: 'Keyboard shortcuts', group: 'Window', keywords: ['keys', 'help', 'reference', 'bindings', 'palette'] },
  { id: 'clear-recents', label: 'Clear recent files', group: 'Data', keywords: ['history', 'recents', 'remove'] },
  { id: 'clear-data', label: 'Delete saved reading data…', group: 'Data', keywords: ['reset', 'positions', 'progress', 'erase'] },
];

/** The keyboard model, kept separate from what each command does. */
export type Shortcut = {
  id: string;
  /** The key's value, compared lower-cased. Ignored when `code` is given. */
  key: string;
  /** The physical key, for bindings whose `key` changes with Shift or the layout (Shift+0 types `)`; Alt+1 types a symbol on macOS). */
  code?: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  /** ⌘ on macOS. Every other binding requires it to be up, so OS-level ⌘ shortcuts still reach the webview. */
  meta?: boolean;
};

/** A binding for Ctrl and the same one for ⌘, where the platform's modifier is the natural one. */
const orCommand = (shortcut: Shortcut): Shortcut[] => [{ ...shortcut, ctrl: true }, { ...shortcut, ctrl: false, meta: true }];
/** Select tab 1…8 and, with 9, the last one: Alt+digit everywhere, ⌘+digit on macOS (there the native Window menu takes ⌘+digit first and emits `select-tab-request`; see install_menu in main.rs). (Ctrl+2…4 are the fit, spread and preview commands.) */
export const TAB_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export const tabShortcutId = (digit: number) => `select-tab-${digit}`;
/** The digit a `select-tab-N` id stands for, or undefined for any other id. */
export const tabDigit = (id: string | undefined): number | undefined => {
  const digit = id?.startsWith('select-tab-') ? Number(id.slice('select-tab-'.length)) : NaN;
  return (TAB_DIGITS as readonly number[]).includes(digit) ? digit : undefined;
};

/**
 * Shortcuts handled by the global keydown listener. `key` is compared lower-cased against
 * `event.key.toLowerCase()`; `Ctrl +` also accepts `=` because shift-less keyboards emit it.
 *
 * `command-palette` is here so the binding is testable, but it is not a command in COMMANDS:
 * it is how the interface reaches the palette, not something the palette dispatches.
 */
export const SHORTCUTS: readonly Shortcut[] = [
  { id: 'command-palette', key: 'k', ctrl: true },
  { id: 'library', key: 'b', ctrl: true },
  { id: 'library-search', key: 'f', ctrl: true, shift: true },
  { id: 'pin', key: 't', ctrl: true, shift: true },
  { id: 'lock', key: 'l', ctrl: true, shift: true },
  { id: 'open', key: 'o', ctrl: true },
  { id: 'goto', key: 'g', ctrl: true },
  { id: 'find', key: 'f', ctrl: true },
  { id: 'fit-page', key: '0', ctrl: true },
  { id: 'actual-size', key: '0', code: 'Digit0', shift: true },
  { id: 'fit-width', key: '2', ctrl: true },
  { id: 'spread', key: '3', ctrl: true },
  { id: 'page-strip', key: '4', ctrl: true },
  { id: 'smaller', key: '-', ctrl: true },
  { id: 'larger', key: '+', ctrl: true },
  { id: 'larger', key: '=', ctrl: true },
  { id: 'back', key: 'arrowleft', alt: true },
  ...orCommand({ id: 'new-tab', key: 't' }),
  ...orCommand({ id: 'send-to-agent', key: 'enter', shift: true }),
  ...orCommand({ id: 'send-area-to-agent', key: 'a', shift: true }),
  ...orCommand({ id: 'close-tab', key: 'w' }),
  ...orCommand({ id: 'split-right', key: '\\' }),
  ...orCommand({ id: 'split-down', key: '\\', code: 'Backslash', shift: true }),
  { id: 'next-tab', key: 'tab', ctrl: true },
  { id: 'previous-tab', key: 'tab', ctrl: true, shift: true },
  // Ctrl Alt (⌥⌘ on macOS) with an arrow moves the focus to the neighbouring pane. Not split there is none, and ← and → are the next and previous tab as they always were (see `main.ts`).
  ...orCommand({ id: 'focus-pane-left', key: 'arrowleft', alt: true }),
  ...orCommand({ id: 'focus-pane-right', key: 'arrowright', alt: true }),
  ...orCommand({ id: 'focus-pane-up', key: 'arrowup', alt: true }),
  ...orCommand({ id: 'focus-pane-down', key: 'arrowdown', alt: true }),
  ...TAB_DIGITS.flatMap(digit => [{ id: tabShortcutId(digit), key: String(digit), code: `Digit${digit}`, alt: true }, { id: tabShortcutId(digit), key: String(digit), code: `Digit${digit}`, meta: true }]),
];

/** The shortcut ids that move the focus to a neighbouring pane, and the direction each means. */
export const FOCUS_PANE_DIRECTIONS = { 'focus-pane-left': 'left', 'focus-pane-right': 'right', 'focus-pane-up': 'up', 'focus-pane-down': 'down' } as const;
/** Shortcut ids that are interface affordances rather than dispatchable commands. */
export const INTERFACE_SHORTCUTS: readonly string[] = ['command-palette', ...Object.keys(FOCUS_PANE_DIRECTIONS), ...TAB_DIGITS.map(tabShortcutId)];

/**
 * Which action an event reaches, or undefined. Modifier state must match exactly, except
 * that `larger` is reachable through both `+` and `=`.
 */
export function shortcutFor(event: { key: string; code?: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey?: boolean }): string | undefined {
  const key = event.key.toLowerCase();
  return SHORTCUTS.find(shortcut => (shortcut.code ? shortcut.code === event.code : shortcut.key === key)
    && Boolean(shortcut.meta) === Boolean(event.metaKey)
    && Boolean(shortcut.ctrl) === event.ctrlKey
    && Boolean(shortcut.alt) === event.altKey
    && Boolean(shortcut.shift) === event.shiftKey)?.id;
}

/** Whether a document of `format` can use the command; a command with no `formats` suits every document. */
export function appliesTo(command: Command, format: string | undefined): boolean {
  return !command.formats || command.formats.some(candidate => candidate === format);
}

/**
 * What the split commands need to know: how many panes the window has, how many documents are open as tabs, the window's width, and the pane that would be split (its size, in CSS px, and
 * how many document tabs it holds). Not split, the one pane is the reading area and its tabs are the documents.
 */
export type SplitContext = { panes: number; documents: number; windowWidth: number; width: number; height: number; tabs: number };

/** Why a pane cannot be split along `axis` (`right` puts the new pane beside it, `down` below it) now, or undefined when it can. */
export function splitReason(axis: 'right' | 'down', context: SplitContext): string | undefined {
  const split = context.panes > 1;
  if (context.panes >= MAX_PANES) return 'A window holds at most four panes';
  if (context.windowWidth < MIN_SPLIT_WINDOW || (!split && context.width < (axis === 'right' ? SPLIT_WIDTH : MIN_PANE_WIDTH))) return 'The window is too narrow to split';
  if (axis === 'right' && context.width < SPLIT_WIDTH) return 'This pane is too narrow to split';
  if (axis === 'down' && context.height < SPLIT_HEIGHT) return 'This pane is too short to split';
  if (split ? context.tabs < 2 : context.documents < 2) return split ? 'Open another document first' : 'Open a second document to split';
  return undefined;
}

/** What Agent control looks like to the commands that talk to an agent: whether it is on, whether any text is selected to send, and whether the document shown can give the pixels of an area. */
export type AgentContext = { enabled: boolean; selection: boolean; area: boolean };

/** Why a command cannot run right now, or undefined when it can. */
export function unavailableReason(command: Command, context: { hasDocument: boolean; desktop: boolean; format?: string; split?: SplitContext; agent?: AgentContext }): string | undefined {
  if (command.requiresDocument && !context.hasDocument) return 'Open a document first';
  const split = context.split;
  if (split && (command.split === 'on' || command.split === 'two') && split.panes < 2) return 'Split the window first';
  if (split && command.split === 'two' && split.panes > 2) return "Choose a pane from the tab's menu ▸ Move to pane";
  if (split && (command.split === 'right' || command.split === 'down')) { const reason = splitReason(command.split, split); if (reason) return reason; }
  if (command.requiresDesktop && !context.desktop) return 'Available in the desktop app';
  if (command.needsAgent) {
    if (!context.agent?.enabled) return 'Turn on Agent control in Settings first';
    if (command.agentTarget === 'area') { if (!context.agent.area) return 'Area capture works on PDF pages and images; select text instead.'; }
    else if (!context.agent.selection) return 'Select some text first';
  }
  if (context.hasDocument && !appliesTo(command, context.format)) return `Available for ${command.formats!.map(format => format.toUpperCase()).join(' and ')} documents`;
  return undefined;
}

/** One line of the keyboard shortcut reference: what it does and its keys, one key cap each. */
export type ShortcutRow = { label: string; keys: readonly string[]; note?: string };
export type ShortcutSection = { title: string; rows: readonly ShortcutRow[] };

/** Keys the readers handle themselves (they are not commands), shown before the catalog. */
const MOVING_KEYS: readonly ShortcutRow[] = [
  { label: 'Next / previous page', keys: ['PgDn', 'PgUp'] },
  { label: 'Turn the page in page mode', keys: ['→', '←'] },
  { label: 'Scroll', keys: ['↑', '↓'] },
  { label: 'First / last location', keys: ['Home', 'End'] },
  { label: 'Pan or move the page', keys: ['H'], note: 'or middle-drag' },
];
/** Keys of the interface itself, shown after the catalog. */
const INTERFACE_KEYS: readonly ShortcutRow[] = [
  { label: 'Command palette', keys: ['Ctrl', 'K'] },
  { label: 'Go to tab 1–8 / last tab', keys: ['Alt', '1…9'], note: 'or ⌘ 1…9 on macOS' },
  { label: 'Resize the library or the split', keys: ['←', '→'], note: 'on its divider' },
  { label: 'Next pane, while split', keys: ['Ctrl', '\\'], note: 'or ⌘ \\ on macOS' },
  { label: 'Focus the pane to the left / right / above / below', keys: ['Ctrl', 'Alt', '←→↑↓'], note: 'or ⌥ ⌘ on macOS' },
  { label: 'Close a dialog or popover', keys: ['Esc'] },
];

/**
 * The keyboard shortcut reference, generated from the catalog so it cannot drift from the
 * palette: every command with a shortcut, in palette order, between the keys that move through
 * a document and the interface's own keys. Desktop-only commands are left out of the browser.
 */
export function shortcutReference(context: { desktop: boolean }): ShortcutSection[] {
  const catalog = GROUP_ORDER.map(group => ({
    title: group,
    rows: COMMANDS.filter(command => command.group === group && command.shortcut && !(command.requiresDesktop && !context.desktop))
      .map(command => ({ label: command.label.replace(/…$/, ''), keys: command.shortcut!.split(' ') })),
  })).filter(section => section.rows.length);
  return [{ title: 'Moving around', rows: MOVING_KEYS }, ...catalog, { title: 'Anywhere', rows: INTERFACE_KEYS }];
}

/**
 * Scores a command against a query, or returns undefined when it does not match.
 *
 * Matching is deliberately forgiving, because the palette's job is to be quicker than the
 * menu: words may appear anywhere, prefixes count, and a subsequence of initials still matches
 * ("tp" finds "Toggle pin"). Score order favours, in turn, an exact label, a label prefix, a
 * word prefix inside the label, a label substring, then the same tests against keywords.
 */
export function scoreCommand(command: Command, query: string): number | undefined {
  const needle = query.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  if (!needle) return 0;
  const label = command.label.toLocaleLowerCase();
  const words = label.split(/[\s/&]+/).filter(Boolean);
  const keywords = command.keywords ?? [];

  // An exact or prefix match on the label is what a user most likely meant.
  if (label === needle) return 1000;
  if (label.startsWith(needle)) return 900 - label.length / 100;

  // A word inside the label starting with the query outranks one buried mid-word.
  const wordIndex = words.findIndex(word => word.startsWith(needle));
  if (wordIndex >= 0) return 800 - wordIndex * 10 - label.length / 100;
  if (label.includes(needle)) return 700;

  // Keywords are synonyms: still a match, but a step below anything in the label. An exact
  // keyword ("jump" -> goto) is the user naming the thing, so it sits just under a word match
  // on the label but above a bare label substring.
  if (keywords.some(keyword => keyword.toLocaleLowerCase() === needle)) return 750;
  for (const keyword of keywords) {
    const term = keyword.toLocaleLowerCase();
    if (term.startsWith(needle)) return 500;
    if (term.includes(needle)) return 400;
  }

  // Initials / scattered subsequence, e.g. "tcp" for "Toggle cover page".
  if (isSubsequence(needle, label)) return 300 - label.length / 100;

  return undefined;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let at = 0;
  for (const character of haystack) if (character === needle[at]) at++;
  return at === needle.length;
}

/** Every command matching `query`, best first, then in catalog order for equal scores. */
export function searchCommands(query: string, commands: readonly Command[] = COMMANDS): Command[] {
  return commands
    .map((command, index) => ({ command, index, score: scoreCommand(command, query) }))
    .filter((entry): entry is { command: Command; index: number; score: number } => entry.score !== undefined)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(entry => entry.command);
}

/** A typed request the catalog cannot express on its own: a place to go or words to find. */
export type Intent = { kind: 'goto'; target: string } | { kind: 'find'; text: string };

const GOTO_REQUEST = /^(?:go\s*to|goto|jump\s*to|page|pg|p\.?|line)?\s*(\d+(?:\.\d+)?%?)$/i;
const FIND_REQUEST = /^(?:find|search(?:\s+for)?|where\s+is|where's)\s+(.+)$/i;

/**
 * Reads a palette query as a request, without a model: "40", "page 40" and "35%" go to that
 * location (the adapter decides whether it is a page, a line or a percentage), and "find
 * lifetimes" finds the words after the verb. Anything else is left to the command search.
 */
export function parseIntent(query: string): Intent | undefined {
  const text = query.trim();
  const go = GOTO_REQUEST.exec(text);
  if (go) return { kind: 'goto', target: go[1] };
  const find = FIND_REQUEST.exec(text);
  if (find && find[1].trim()) return { kind: 'find', text: find[1].trim() };
  return undefined;
}

export type GroupedCommands = { group: CommandGroup; commands: Command[] };

/** Commands grouped for display, preserving catalog order within each group and dropping empty groups. */
export function groupCommands(commands: readonly Command[]): GroupedCommands[] {
  return GROUP_ORDER
    .map(group => ({ group, commands: commands.filter(command => command.group === group) }))
    .filter(section => section.commands.length > 0);
}
