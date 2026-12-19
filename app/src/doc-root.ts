// The open DocRoot: opening and choosing it, its listing and note index (with the cache), and watcher events (D16).
import { invoke } from '@tauri-apps/api/core';
import { open as openFolderDialog } from '@tauri-apps/plugin-dialog';
import { fold, NoteIndex, semanticExcludedFolders, withoutTrash } from '@notwik/core';
import type { AppState } from './app-state.svelte';
import { t } from './i18n';
import { WEB } from './platform';
import type { Queue } from './queue';
import type { Saving } from './saving';
import { LocalFsStorage } from './storage/local-fs';
import type { Tabs } from './tabs';

const INDEXING_SHOWN_AFTER_MS = 300;

export class DocRoot {
  private unwatch: (() => void) | null = null;
  private indexTimer: ReturnType<typeof setTimeout> | undefined;
  private changeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Called after every refresh of the listing and index (the semantic service syncs then). */
  onRefreshed: () => void = () => {};

  constructor(
    private readonly app: AppState,
    private readonly queue: Queue,
    private readonly tabs: Tabs,
    private readonly saving: Saving,
  ) {}

  /** Re-reads the listing and updates the index, the tag lists and the selection. */
  refresh = async () => {
    const app = this.app;
    // The trash of MCP and web deletions (.notwik-trash) is not part of the notes: not in the tree, the index or the search (T149).
    app.entries = app.storage ? withoutTrash(await app.storage.list()) : [];
    // Categories with `semantic_search: false` in their .notwik.yaml (T143, T173).
    const excluded = app.storage ? await semanticExcludedFolders(app.storage, app.entries) : [];
    if (excluded.join('\n') !== app.semanticExclude.join('\n')) app.semanticExclude = excluded;
    if (app.storage) {
      // On the web the server keeps the authoritative NoteIndex; pull a fresh snapshot instead of N file reads after bulk changes.
      if (WEB && app.noteIndex.staleCount(app.entries) > 5) {
        app.noteIndex.restore((await invoke<string | null>('index_load', { docRoot: app.storage.root })) ?? '');
      }
      const started = Date.now();
      // Shown only when reading takes a while, so that a watcher refresh of one note does not flicker.
      const progress = (done: number, total: number) => {
        app.indexing = done < total && Date.now() - started > INDEXING_SHOWN_AFTER_MS ? { done, total } : null;
      };
      try {
        if (await app.noteIndex.update(app.storage, app.entries, progress)) this.saveIndexLater();
      } finally {
        app.indexing = null;
      }
    }
    app.allTags = app.noteIndex.tags();
    app.statuses = app.noteIndex.statuses();
    // A selected tag that no note has any more could not be unselected.
    const kept = app.tagFilter.filter((tag) => app.allTags.some((a) => fold(a.tag) === fold(tag)));
    if (kept.length !== app.tagFilter.length) app.tagFilter = kept;
    app.indexVersion++;
    if (app.selected && !app.entries.some((e) => e.path === app.selected!.path)) app.selected = null;
    this.onRefreshed();
  };

  private saveIndexLater() {
    // The web server owns and persists the shared index; browser uploads would only duplicate traffic and race across users.
    if (WEB) return;
    clearTimeout(this.indexTimer);
    const [root, index] = [this.app.storage!.root, this.app.noteIndex];
    // The cache only speeds up the next start; a failure is reported but changes nothing else.
    this.indexTimer = setTimeout(() => void invoke('index_save', { docRoot: root, data: index.serialize() }).catch(this.app.report), 2000);
  }

  private onDocRootChange = () => {
    clearTimeout(this.changeTimer);
    this.changeTimer = setTimeout(() => void this.queue.run(async () => {
      await this.refresh();
      const present = new Set(this.app.entries.map((e) => e.path));
      for (const tab of this.app.tabs) {
        if (tab.lazyPath !== null) {
          if (!present.has(tab.lazyPath)) tab.lazyPath = null;
        } else {
          await tab.session.checkExternal();
        }
      }
    }), 200);
  };

  /** Runs inside the queue. */
  openDocRoot = async (root: string) => {
    const app = this.app;
    if (!(await this.saving.leave(app.tabs))) return;
    const next = await LocalFsStorage.open(root);
    this.unwatch?.();
    this.tabs.keepStoredTabs = true;
    for (const tab of [...app.tabs]) this.tabs.dropTab(tab);
    app.storage = next;
    app.noteIndex = new NoteIndex();
    app.noteIndex.restore((await invoke<string | null>('index_load', { docRoot: next.root })) ?? '');
    app.query = '';
    app.tagFilter = [];
    app.docRoot = next.root;
    app.semanticExclude = [];
    app.selected = null;
    app.expanded.clear();
    app.message = null;
    await this.refresh();
    this.unwatch = await next.watch(this.onDocRootChange);
    await invoke('settings_set_doc_root', { path: next.root });
    try {
      await this.tabs.restoreTabs();
    } finally {
      this.tabs.keepStoredTabs = false;
    }
  };

  /** Drops the index and reads every note again; the cache is rewritten afterwards. */
  rebuildIndex = () => this.queue.run(async () => {
    if (!this.app.storage) return;
    this.app.noteIndex = new NoteIndex();
    if (WEB) this.app.noteIndex.restore((await invoke<string | null>('index_rebuild')) ?? '');
    await this.refresh();
  });

  chooseDocRoot = async () => {
    const root = await openFolderDialog({ directory: true, title: t.chooseDocRoot });
    if (typeof root === 'string') await this.queue.run(() => this.openDocRoot(root));
  };

  /** The window is going away. */
  close = () => {
    this.unwatch?.();
  };
}
