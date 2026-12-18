// Saving notes: autosave timer (D12, D28), the unsaved-changes dialogs before closing, replacing or file
// operations, Save, the conflict actions (D16) and edits of the note properties.
import { invoke } from '@tauri-apps/api/core';
import { assertPathLength, childNames, dirname, isoTimestamp, joinDocRootPath, noteStem, uniqueName } from '@notwik/core';
import type { AppState } from './app-state.svelte';
import type { Dialogs } from './dialogs.svelte';
import { t } from './i18n';
import type { Queue } from './queue';
import type { Tab } from './tab';
import type { TabGuard, Tabs } from './tabs';
import type { Autosave } from './ui/types';

export class Saving implements TabGuard {
  private syncTimer: ReturnType<typeof setTimeout> | undefined;
  private dirtyPending = new Set<Tab>();

  /** `refresh` re-reads the DocRoot listing and the index after a file was written. */
  constructor(
    private readonly app: AppState,
    private readonly dialogs: Dialogs,
    private readonly queue: Queue,
    private readonly tabs: Tabs,
    private readonly refresh: () => Promise<void>,
  ) {}

  /** Saves every tab; the first one that cannot be saved is shown. */
  saveTabs = async (which: Tab[] = this.app.tabs): Promise<boolean> => {
    for (const tab of which) {
      if (!(await tab.session.save())) {
        await this.tabs.activate(tab);
        this.app.message = t.resolveFirst;
        return false;
      }
    }
    return true;
  };

  /**
   * Asks before notes are closed or replaced. With autosave they are simply saved; without it the user
   * chooses. Returns false when the action must not go on; 'discard' leaves the changes unwritten.
   */
  leave = async (which: Tab[]): Promise<'saved' | 'discard' | false> => {
    const dirty = which.filter((tab) => tab.session.dirty);
    if (!this.app.autosave.enabled && dirty.length) {
      const choice = await this.dialogs.askUnsaved(dirty.map((tab) => tab.session.path!), dirty.length > 1 ? t.saveAll : t.saveNow, true);
      if (choice === 'cancel') return false;
      if (choice === 'discard') return 'discard';
    }
    do {
      if (!(await this.saveTabs(which))) return false;
      // Typing may continue while a write is in progress.
    } while (which.some((tab) => tab.session.dirty));
    return 'saved';
  };

  /** Before the left note is replaced by another one. */
  releaseCurrent = async (): Promise<boolean> => {
    const current = this.app.leftTab();
    if (!current || this.app.autosave.enabled) return true;
    const result = await this.leave([current]);
    if (result === false) {
      // The tree already shows the entry that was clicked.
      this.app.selectNote(current.session.path!);
      return false;
    }
    if (result === 'discard') await current.session.discard();
    return true;
  };

  /** Before an operation that works with the files: the notes have to be written first. */
  savedFirst = async (which: Tab[] = this.app.tabs): Promise<boolean> => {
    const dirty = which.filter((tab) => tab.session.dirty);
    if (!this.app.autosave.enabled && dirty.length && (await this.dialogs.askUnsaved(dirty.map((tab) => tab.session.path!), t.saveAndContinue, false)) !== 'save') return false;
    return this.saveTabs(which);
  };

  private scheduleSave(tab: Tab) {
    const app = this.app;
    clearTimeout(tab.autosave);
    if (!app.autosave.enabled) return;
    // A conflict is shown by the tab and the banner; no message is needed here.
    tab.autosave = setTimeout(() => void this.queue.run(async () => { if (app.autosave.enabled && app.tabs.includes(tab)) await tab.session.save(); }), app.autosave.seconds * 1000);
  }

  applySettings = async (next: Autosave) => {
    this.dialogs.settingsOpen = false;
    try {
      await invoke('settings_set_autosave', { ...next });
    } catch (e) {
      this.app.report(e);
      return;
    }
    this.app.autosave = next;
    for (const tab of this.app.tabs) {
      if (tab.session.dirty) this.scheduleSave(tab);
      else clearTimeout(tab.autosave);
    }
  };

  /** The note in a tab was edited: refresh its dirty status soon and, with autosave, save it after a quiet period. */
  changed = (tab: Tab) => {
    this.dirtyPending.add(tab);
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      const pending = [...this.dirtyPending];
      this.dirtyPending.clear();
      this.app.sync(pending);
    }, 150);
    this.scheduleSave(tab);
  };

  // The panel passes the id of its own tab: a field may report its value while another tab is being shown.
  changeTags = (id: number, next: string[]) => {
    const tab = this.app.tabs.find((t) => t.id === id);
    if (!tab) return;
    tab.session.setTags(next);
    this.app.sync([tab]);
    this.scheduleSave(tab);
  };

  changeProperty = (id: number, name: 'author' | 'status', value: string) => {
    const tab = this.app.tabs.find((t) => t.id === id);
    if (!tab) return;
    tab.session.setProperty(name, value);
    this.app.sync([tab]);
    this.scheduleSave(tab);
  };

  /** The author field was left or confirmed. */
  authorEntered = (value: string) => {
    if (this.app.defaultAuthor || !value) return;
    this.app.defaultAuthor = value;
    void invoke('settings_set_author', { author: value }).catch(this.app.report);
  };

  save = () => {
    void this.queue.run(async () => {
      const tab = this.app.currentTab();
      if (tab && (await this.saveTabs([tab]))) this.app.message = null;
    });
  };

  /** Conflict: the text of the editor goes to a new file next to the note. */
  saveCopy = async () => {
    const app = this.app;
    await this.queue.run(async () => {
      this.dialogs.conflictDiff = null;
      const session = app.currentTab()!.session;
      const path = session.path!;
      const dir = dirname(path);
      // '2026-11-28T18:30:00+01:00' → '2026-11-28 1830'
      const iso = isoTimestamp(new Date());
      const stamp = `${iso.slice(0, 10)} ${iso.slice(11, 13)}${iso.slice(14, 16)}`;
      const taken = childNames(await app.storage!.list(), dir);
      const copy = joinDocRootPath(dir, uniqueName(`${noteStem(path)} ${t.conflictCopySuffix(stamp)}.html`, taken));
      assertPathLength(app.storage!.root, copy);
      await session.saveAs(copy);
      await this.refresh();
      app.reveal(copy);
      app.message = null;
    });
  };

  /** Conflict: throw the editor text away or write it over the file. */
  resolve = (how: 'discard' | 'overwrite') => {
    void this.queue.run(async () => {
      this.dialogs.conflictDiff = null;
      await this.app.currentTab()?.session[how]();
      await this.refresh();
      this.app.message = null;
    });
  };

  /** Conflict: compare the rendered content and formatting of the file version and the editor version (T127). */
  compare = () => {
    void this.queue.run(async () => {
      const tab = this.app.currentTab();
      if (!tab) return;
      const versions = await tab.session.conflictVersions();
      this.app.sync([tab]);
      this.dialogs.conflictDiff = versions;
    });
  };
}
