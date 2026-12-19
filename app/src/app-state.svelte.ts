// Reactive state of the main window, shared by the modules that act on it; App.svelte creates one instance.
import type { Release } from './update-check';
import { SvelteSet } from 'svelte/reactivity';
import {
  basename, buildTree, dirname, isMarkdownPath, NoteIndex, noteStem, type Conflict, type IndexedNote, type NoteProperties,
  type SearchHit, type StorageEntry, type TagMode, type TreeNode,
} from '@notwik/core';
import { lockScroll } from './editor/scroll-lock';
import { errorText, type Language } from './i18n';
import type { LocalFsStorage } from './storage/local-fs';
import type { Tab } from './tab';
import type { AppPaths, Autosave, McpSettings, SemanticInstallStatus, SemanticSettings, SemanticStatus, ServicesStatus, TabView } from './ui/types';
import { BUILT_IN_THEME, type ThemeState } from './theme-files';

export class AppState {
  storage: LocalFsStorage | null = null;
  noteIndex = new NoteIndex();
  /** Author of new notes; remembered from the first author the user fills in. */
  defaultAuthor = '';

  docRoot = $state<string | null>(null);
  entries = $state.raw<StorageEntry[]>([]);
  tree = $derived(buildTree(this.entries));
  selected = $state.raw<TreeNode | null>(null);
  readonly expanded = new SvelteSet<string>();
  tabs = $state.raw<Tab[]>([]);
  /** Tab shown on the left (or alone). */
  activeId = $state<number | null>(null);
  /** Tab shown on the right; while set, activeId is set too and differs. */
  sideId = $state<number | null>(null);
  focusRight = $state(false);
  /** The tab the toolbar, properties and links belong to. */
  currentId = $derived(this.focusRight && this.sideId !== null ? this.sideId : this.activeId);
  locked = $state(false);
  private unlockScroll: (() => void) | null = null;
  /** The two notes the scroll lock was set for. */
  private lockedPair = '';
  /** Mounted editors stay in the order of creation: reordering tabs must not move (and so reload) their frames. */
  mounted = $derived(this.tabs.filter((t) => t.mounted).sort((a, b) => a.id - b.id));
  tabViews = $state.raw<TabView[]>([]);
  openPath = $state<string | null>(null);
  dirty = $state(false);
  conflict = $state<Conflict>(null);
  blocked = $state(false);
  tags = $state.raw<string[]>([]);
  canTag = $state(false);
  /** The shown note is read only (Markdown, T145). */
  readOnly = $state(false);
  properties = $state.raw<NoteProperties>({ author: '', status: '', created: '', modified: '' });
  statuses = $state.raw<string[]>([]);
  message = $state<string | null>(null);
  /** Update check at startup (T169, desktop only) and the newer release it found. */
  checkUpdates = $state(true);
  update = $state.raw<Release | null>(null);
  query = $state('');
  tagFilter = $state.raw<string[]>([]);
  tagMode = $state<TagMode>('or');
  allTags = $state.raw<{ tag: string; count: number }[]>([]);
  /** Notes read so far while the index is being built; null when idle or still too short to show. */
  indexing = $state.raw<{ done: number; total: number } | null>(null);
  /** Bumped when the index changes, so that the results are recomputed. */
  indexVersion = $state(0);
  /** Optional semantic search: settings, state of the service, the "by meaning" switch of the search box and its hits. */
  semantic = $state.raw<SemanticSettings>({ enabled: false, executable: '' });
  semanticInstall = $state.raw<SemanticInstallStatus>({ state: 'idle', detail: '' });
  /** Folders of the open DocRoot left out of the semantic search (T141). */
  semanticExclude = $state.raw<string[]>([]);
  /** The MCP server the app runs, and the state of both services (D51). */
  mcp = $state.raw<McpSettings>({ enabled: false, port: 7732, writeDir: '.', usageLog: true, usageLogPath: '', requireToken: false });
  /** Where the MCP usage log goes when the settings give no path. */
  usageLogDefault = $state('');
  /** Where the app keeps its files; null until read. */
  paths = $state.raw<AppPaths | null>(null);
  services = $state.raw<ServicesStatus>({ semantic: { state: 'off', detail: '' }, mcp: { state: 'off', detail: '' } });
  /** The language saved in the settings; the shown one (`language` in i18n) changes after a restart. */
  storedLanguage = $state<Language>('cs');
  semanticStatus = $state<SemanticStatus>('off');
  semanticMode = $state(false);
  semanticHits = $state.raw<SearchHit[] | null>(null);
  results = $derived.by<SearchHit[] | null>(() => {
    void this.indexVersion;
    if (this.semantic.enabled && this.semanticMode && this.query.trim()) return this.semanticHits ?? [];
    return this.query.trim() || this.tagFilter.length ? this.noteIndex.search(this.query, this.tagFilter, { tagMode: this.tagMode }) : null;
  });
  // Each of these walks the whole index, so they follow the shown note and the index, not every edit.
  backlinks = $derived.by<IndexedNote[]>(() => { void this.indexVersion; return this.openPath ? this.noteIndex.backlinks(this.openPath) : []; });
  brokenLinks = $derived.by<string[]>(() => { void this.indexVersion; return this.openPath ? this.noteIndex.broken(this.openPath) : []; });
  orphans = $derived.by<string[]>(() => { void this.indexVersion; return this.openPath ? this.noteIndex.orphans(this.openPath) : []; });
  /** Saving on its own after `seconds` without a change (D12); off = only Save and the dialogs write. */
  autosave = $state.raw<Autosave>({ enabled: false, seconds: 2 });
  /** Chosen UI theme, the themes available and the problems found in the theme file. */
  theme = $state.raw<ThemeState>({ name: BUILT_IN_THEME, names: [BUILT_IN_THEME], warnings: [] });

  tabById = (id: number | null) => this.tabs.find((tab) => tab.id === id) ?? null;
  leftTab = () => this.tabById(this.activeId);
  currentTab = () => this.tabById(this.currentId);
  private pair = () => `${this.activeId}:${this.leftTab()?.path}|${this.sideId}:${this.tabById(this.sideId)?.path}`;

  /** Shows an error in the message banner. */
  report = (e: unknown) => { this.message = errorText(e); };

  /**
   * Copies the state of the tabs and of the active note into what the window shows.
   * `dirtyTabs` limits which tabs re-read `session.dirty` (serializing editor content); omitted = check every tab.
   */
  sync = (dirtyTabs?: Iterable<Tab>) => {
    if (this.locked && this.pair() !== this.lockedPair) this.unlock();
    const toCheck = dirtyTabs === undefined ? this.tabs : dirtyTabs;
    for (const tab of toCheck) tab.dirty = tab.mounted ? tab.session.dirty : false;
    const current = this.currentTab();
    const session = current?.session;
    this.tabViews = this.tabs.map((tab) => ({
      id: tab.id, path: tab.path ?? '', title: noteStem(tab.path ?? ''), dirty: tab.dirty, conflict: tab.session.conflict,
    }));
    this.openPath = current?.path ?? null;
    this.dirty = current?.dirty ?? false;
    this.conflict = session?.conflict ?? null;
    this.blocked = current?.noteEditor.blocked ?? false;
    this.tags = session?.tags ?? [];
    this.canTag = session?.canTag ?? false;
    this.readOnly = session?.readOnly ?? false;
    this.properties = session?.properties ?? { author: '', status: '', created: '', modified: '' };
  };

  unlock = () => {
    this.unlockScroll?.();
    this.unlockScroll = null;
    this.locked = false;
  };

  toggleLock = () => {
    if (this.locked) return this.unlock();
    const left = this.leftTab()?.editor;
    const right = this.tabById(this.sideId)?.editor;
    if (!left || !right) return;
    this.unlockScroll = lockScroll(left.getWin(), right.getWin());
    this.lockedPair = this.pair();
    this.locked = true;
  };

  /** Folder that new entries go to: the selected folder or the folder of the selected note. */
  targetDir = () => (this.selected ? (this.selected.kind === 'dir' ? this.selected.path : dirname(this.selected.path)) : '');

  reveal = (path: string) => {
    for (let dir = dirname(path); dir; dir = dirname(dir)) this.expanded.add(dir);
  };

  expandAll = () => {
    for (const entry of this.entries) if (entry.kind === 'dir') this.expanded.add(entry.path);
  };

  /** The tree selection follows the shown note, so that rename and delete act on it. */
  selectNote = (path: string) => {
    this.reveal(path);
    this.selected = noteNode(path);
  };
}

/** The note shown in the note bar, in the form the file operations take. */
export const noteNode = (path: string): TreeNode => ({ name: basename(path), path, kind: 'note', children: [], ...(isMarkdownPath(path) ? { readOnly: true as const } : {}) });
