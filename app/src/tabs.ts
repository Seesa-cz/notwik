// Tabs of the main window: opening, activating, closing and reordering, side by side (D26, D27), and the
// open tabs remembered per DocRoot.
import { tick } from 'svelte';
import { invoke } from '@tauri-apps/api/core';
import type { AppState } from './app-state.svelte';
import { t } from './i18n';
import type { Queue } from './queue';
import { Tab } from './tab';

/** What the tabs need from saving before a note is closed or replaced. */
export interface TabGuard {
  releaseCurrent(): Promise<boolean>;
  leave(which: Tab[]): Promise<'saved' | 'discard' | false>;
}

export class Tabs {
  private lastTabId = 0;
  /** Tabs state as last written to the settings; nothing is written while tabs are being restored or closed. */
  private storedTabs = '';
  keepStoredTabs = false;

  constructor(
    private readonly app: AppState,
    private readonly queue: Queue,
    private readonly guard: TabGuard,
    private readonly docRootUrl: string,
  ) {}

  /** Remembers the open notes of this DocRoot for the next start. */
  storeTabs = () => {
    const app = this.app;
    if (!app.storage || this.keepStoredTabs) return;
    const paths = app.tabs.flatMap((tab) => tab.session.path ?? []);
    const state = { docRoot: app.storage.root, tabs: paths, active: app.leftTab()?.session.path ?? null, side: app.tabById(app.sideId)?.session.path ?? null };
    const next = JSON.stringify(state);
    if (next === this.storedTabs) return;
    this.storedTabs = next;
    void invoke('settings_set_tabs', state).catch(app.report);
  };

  /** Shows the tab where it belongs: the right one on the right, any other on the left. */
  activate = async (tab: Tab, focus = false) => {
    const app = this.app;
    if (tab.id === app.sideId) {
      app.focusRight = true;
    } else {
      app.activeId = tab.id;
      app.focusRight = false;
    }
    if (tab.session.path) app.selectNote(tab.session.path);
    app.sync([]);
    this.storeTabs();
    if (!focus) return;
    // A hidden editor cannot take the focus.
    await tick();
    tab.editor?.focus();
  };

  /** The user went into one of the two shown notes. */
  focusPane = (tab: Tab) => {
    const app = this.app;
    const right = tab.id === app.sideId;
    if (right === app.focusRight || (!right && tab.id !== app.activeId)) return;
    app.focusRight = right;
    if (tab.session.path) app.selectNote(tab.session.path);
    app.sync([]);
  };

  /** The tab next to `tab` that is not shown on the right. */
  private neighbour(tab: Tab): Tab | undefined {
    const tabs = this.app.tabs;
    const at = tabs.indexOf(tab);
    return [...tabs.slice(at + 1), ...tabs.slice(0, at).reverse()].find((t) => t.id !== this.app.sideId);
  }

  openRight = async (tab: Tab) => {
    const app = this.app;
    if (app.tabs.length < 2) return;
    const left = tab.id === app.activeId ? (this.neighbour(tab)?.id ?? (app.sideId !== tab.id ? app.sideId : null)) : app.activeId;
    if (left === null) return;
    app.sideId = tab.id;
    app.activeId = left;
    await this.activate(tab, true);
  };

  closeSide = () => {
    const app = this.app;
    app.sideId = null;
    app.focusRight = false;
    const left = app.leftTab();
    if (left) void this.activate(left, true);
  };

  /** Removes a tab without saving; the neighbour becomes active. */
  dropTab = (tab: Tab) => {
    const app = this.app;
    if (!app.tabs.includes(tab)) return;
    const next = this.neighbour(tab);
    if (app.sideId === tab.id) {
      app.sideId = null;
      app.focusRight = false;
    }
    tab.dispose();
    app.tabs = app.tabs.filter((t) => t !== tab);
    if (app.activeId !== tab.id) return;
    app.activeId = null;
    if (next && next !== tab) {
      void this.activate(next);
    } else if (app.sideId !== null) {
      // Only the right note is left: it takes the whole width.
      const side = app.tabById(app.sideId)!;
      app.sideId = null;
      void this.activate(side);
    }
  };

  /** A session closes itself when its clean note disappears. */
  dropClosed = () => {
    for (const tab of this.app.tabs) {
      if (!tab.session.path) this.dropTab(tab);
    }
  };

  /** Opens a note: an already open one is only activated; otherwise in the active or in a new tab. */
  openNote = async (path: string, newTab = false) => {
    const app = this.app;
    const open = app.tabs.find((tab) => tab.session.path === path);
    if (open) {
      await this.activate(open);
      return;
    }
    const current = app.leftTab();
    if (current && !newTab) {
      if (!(await this.guard.releaseCurrent())) return;
      if (!(await current.session.open(path))) {
        app.message = t.resolveFirst;
        return;
      }
      app.focusRight = false;
    } else {
      const tab: Tab = new Tab(++this.lastTabId, app.storage!, this.docRootUrl, () => app.sync([]));
      app.tabs = [...app.tabs, tab];
      const previous = app.activeId;
      app.activeId = tab.id;
      app.focusRight = false;
      try {
        await tab.ready;
        await tab.session.open(path);
      } catch (e) {
        app.activeId = previous;
        this.dropTab(tab);
        throw e;
      }
    }
    app.message = null;
  };

  closeTab = async (id: number) => {
    const app = this.app;
    await this.queue.run(async () => {
      const tab = app.tabs.find((t) => t.id === id);
      if (!tab) return;
      if (!(await this.guard.leave([tab]))) return;
      clearTimeout(tab.autosave);
      const wasActive = tab.id === app.currentId;
      this.dropTab(tab);
      const next = app.currentTab();
      if (wasActive && next) await this.activate(next, true);
    });
  };

  /** Moves the tab in front of the one now at `index`. */
  reorderTab = (id: number, index: number) => {
    const app = this.app;
    const from = app.tabs.findIndex((tab) => tab.id === id);
    if (from < 0) return;
    const next = [...app.tabs];
    const [tab] = next.splice(from, 1);
    next.splice(index > from ? index - 1 : index, 0, tab);
    app.tabs = next;
    app.sync([]);
    this.storeTabs();
  };

  cycleTab = (step: 1 | -1) => {
    const tabs = this.app.tabs;
    if (tabs.length < 2) return;
    const at = tabs.findIndex((tab) => tab.id === this.app.currentId);
    void this.activate(tabs[(at + step + tabs.length) % tabs.length], true);
  };

  /** Opens the tabs remembered for the current DocRoot whose notes still exist. */
  restoreTabs = async () => {
    const app = this.app;
    const stored = await invoke<{ tabs: string[]; active: string | null; side: string | null }>('settings_tabs', { docRoot: app.storage!.root });
    const present = new Set(app.entries.map((e) => e.path));
    for (const path of stored.tabs.filter((p) => present.has(p))) {
      try {
        await this.openNote(path, true);
      } catch (e) {
        app.report(e);
      }
    }
    const active = app.tabs.find((tab) => tab.session.path === stored.active) ?? app.tabs[0];
    if (!active) return;
    await this.activate(active);
    const side = app.tabs.find((tab) => tab !== active && tab.session.path === stored.side);
    if (side) {
      await this.openRight(side);
      await this.activate(active, true);
    }
  };
}
