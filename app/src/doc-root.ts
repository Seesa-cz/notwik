// The open DocRoot: opening and choosing it, its listing and note index (with the cache), and watcher events (D16).
import { invoke } from '@tauri-apps/api/core';
import { open as openFolderDialog } from '@tauri-apps/plugin-dialog';
import { fold, NoteIndex, semanticExcludedFolders, writeFolderMeta } from '@notwik/core';
import type { AppState } from './app-state.svelte';
import { t } from './i18n';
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
    app.entries = app.storage ? await app.storage.list() : [];
    // Folders with `semantic_search: false` in their .notwik-folder.yaml (T143).
    const excluded = app.storage ? await semanticExcludedFolders(app.storage, app.entries) : [];
    if (excluded.join('\n') !== app.semanticExclude.join('\n')) app.semanticExclude = excluded;
    if (app.storage) {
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
    clearTimeout(this.indexTimer);
    const [root, index] = [this.app.storage!.root, this.app.noteIndex];
    // The cache only speeds up the next start; a failure is reported but changes nothing else.
    this.indexTimer = setTimeout(() => void invoke('index_save', { docRoot: root, data: index.serialize() }).catch(this.app.report), 2000);
  }

  private onDocRootChange = () => {
    clearTimeout(this.changeTimer);
    this.changeTimer = setTimeout(() => void this.queue.run(async () => {
      await this.refresh();
      for (const tab of this.app.tabs) await tab.session.checkExternal();
    }), 200);
  };

  /** Writes the excluded folders that T141 kept in the app settings into the folders' .notwik-folder.yaml, once (T143). */
  private async takeOverExcluded(root: string) {
    const storage = this.app.storage!;
    const folders = await invoke<string[]>('settings_take_semantic_exclude', { docRoot: root });
    const dirs = new Set((await storage.list()).filter((e) => e.kind === 'dir').map((e) => e.path));
    for (const dir of folders) {
      if (!dirs.has(dir)) continue;
      try {
        await writeFolderMeta(storage, dir, { semanticSearch: false });
      } catch (e) {
        this.app.report(e);
      }
    }
  }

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
    await this.takeOverExcluded(next.root);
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
