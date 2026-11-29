<!-- Main window: navigation (search, tree), tabs with one or two notes side by side, properties, links panel, dialogs;
     its state lives in AppState; runs all file operations through one queue (D16). -->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { convertFileSrc, invoke } from '@tauri-apps/api/core';
  import { open as openFolderDialog } from '@tauri-apps/plugin-dialog';
  import type { Editor } from 'hugerte';
  import ChevronsDownUp from '@lucide/svelte/icons/chevrons-down-up';
  import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
  import FilePlus from '@lucide/svelte/icons/file-plus';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Trash from '@lucide/svelte/icons/trash';
  import {
    addAsset, assetsDirFor, childNames, copyNote, createFolder, createNote, dirname, fold, imageTypeOfName,
    isHiddenName, isNotePath, isoTimestamp, joinDocRootPath, moveEntry, NoteIndex, noteStem, relativeHref, remapPath,
    removeEntry, renameEntry, renameProblem, resolveHref, searchNotes, uniqueName, updateLinksAfterMove,
    type IndexedNote, type TreeNode,
  } from '@notwik/core';
  import { createHugeRte } from './editor/hugerte-setup';
  import { insertLink } from './editor/links';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { errorText, t } from './i18n/cs';
  import { LocalFsStorage } from './storage/local-fs';
  import { AppState, noteNode } from './app-state.svelte';
  import { Tab } from './tab';
  import ContextMenu from './ui/ContextMenu.svelte';
  import Dialog from './ui/Dialog.svelte';
  import LinksPanel from './ui/LinksPanel.svelte';
  import PickerDialog from './ui/PickerDialog.svelte';
  import PropertiesPanel from './ui/PropertiesPanel.svelte';
  import SearchPanel from './ui/SearchPanel.svelte';
  import Navigation from './ui/Navigation.svelte';
  import SettingsDialog from './ui/SettingsDialog.svelte';
  import TagDialog from './ui/TagDialog.svelte';
  import TabBar from './ui/TabBar.svelte';
  import UnsavedDialog from './ui/UnsavedDialog.svelte';
  import type { Autosave, MenuItem, NavigationState, TagSort, UnsavedChoice, UnsavedQuestion } from './ui/types';
  import Tree, { type TreeActions } from './ui/Tree.svelte';

  interface Question { message: string; value?: string; confirmLabel: string; check?: (value: string) => string | null; done: (result: string | null) => void }

  const app = new AppState();
  const docRootUrl = convertFileSrc('', 'docroot');
  let lastTabId = 0;
  /** Tabs state as last written to the settings; nothing is written while tabs are being restored or closed. */
  let storedTabs = '';
  let keepStoredTabs = false;
  let unwatch: (() => void) | null = null;
  let springTimer: ReturnType<typeof setTimeout> | undefined;
  let springPath: string | null = null;

  let ready = $state(false);
  /** Share of the width taken by the left note, in percent. */
  let split = $state(50);
  let resizing = $state(false);
  let areaWidth = $state(0);
  let toolbarHeight = $state(0);
  let propertiesOpen = $state(true);
  let linkChoice = $state.raw<{ notes: IndexedNote[]; done: (note: IndexedNote | null) => void } | null>(null);
  let question = $state.raw<Question | null>(null);
  let settingsOpen = $state(false);
  let tagDialogOpen = $state(false);
  let tagSort = $state<TagSort>('name');
  let navigation = $state.raw<NavigationState>({ width: 280, collapsed: false });
  let navigationPanel = $state<Navigation>();
  let unsaved = $state.raw<UnsavedQuestion | null>(null);
  /** Running drag of a tree entry; target null = a drop here would do nothing. */
  let drag = $state.raw<{ node: TreeNode; x: number; y: number; target: string | null; visible: boolean } | null>(null);
  let menu = $state.raw<{ x: number; y: number; items: MenuItem[] } | null>(null);
  let folderChoice = $state.raw<{ folders: string[]; done: (folder: string | null) => void } | null>(null);
  /** Note remembered by "copy"; pasting works only inside the app. */
  let copied = $state<string | null>(null);

  /** Remembers the open notes of this DocRoot for the next start. */
  function storeTabs() {
    if (!app.storage || keepStoredTabs) return;
    const paths = app.tabs.flatMap((tab) => tab.session.path ?? []);
    const state = { docRoot: app.storage.root, tabs: paths, active: app.leftTab()?.session.path ?? null, side: app.tabById(app.sideId)?.session.path ?? null };
    const next = JSON.stringify(state);
    if (next === storedTabs) return;
    storedTabs = next;
    void invoke('settings_set_tabs', state).catch((e) => (app.message = errorText(e)));
  }

  /** Shows the tab where it belongs: the right one on the right, any other on the left. */
  async function activate(tab: Tab, focus = false) {
    if (tab.id === app.sideId) {
      app.focusRight = true;
    } else {
      app.activeId = tab.id;
      app.focusRight = false;
    }
    if (tab.session.path) app.selectNote(tab.session.path);
    app.sync();
    storeTabs();
    if (!focus) return;
    // A hidden editor cannot take the focus.
    await tick();
    tab.editor?.focus();
  }

  /** The user went into one of the two shown notes. */
  function focusPane(tab: Tab) {
    const right = tab.id === app.sideId;
    if (right === app.focusRight || (!right && tab.id !== app.activeId)) return;
    app.focusRight = right;
    if (tab.session.path) app.selectNote(tab.session.path);
    app.sync();
  }

  /** The tab next to `tab` that is not shown on the right. */
  function neighbour(tab: Tab): Tab | undefined {
    const at = app.tabs.indexOf(tab);
    return [...app.tabs.slice(at + 1), ...app.tabs.slice(0, at).reverse()].find((t) => t.id !== app.sideId);
  }

  async function openRight(tab: Tab) {
    if (app.tabs.length < 2) return;
    const left = tab.id === app.activeId ? (neighbour(tab)?.id ?? (app.sideId !== tab.id ? app.sideId : null)) : app.activeId;
    if (left === null) return;
    app.sideId = tab.id;
    app.activeId = left;
    await activate(tab, true);
  }

  function closeSide() {
    app.sideId = null;
    app.focusRight = false;
    const left = app.leftTab();
    if (left) void activate(left, true);
  }

  /** Removes a tab without saving; the neighbour becomes active. */
  function dropTab(tab: Tab) {
    if (!app.tabs.includes(tab)) return;
    const next = neighbour(tab);
    if (app.sideId === tab.id) {
      app.sideId = null;
      app.focusRight = false;
    }
    tab.dispose();
    app.tabs = app.tabs.filter((t) => t !== tab);
    if (app.activeId !== tab.id) return;
    app.activeId = null;
    if (next && next !== tab) {
      void activate(next);
    } else if (app.sideId !== null) {
      // Only the right note is left: it takes the whole width.
      const side = app.tabById(app.sideId)!;
      app.sideId = null;
      void activate(side);
    }
  }

  function dragDivider(e: PointerEvent) {
    if (!resizing) return;
    const box = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    split = Math.min(80, Math.max(20, ((e.clientX - box.left) / box.width) * 100));
  }

  /** Keeps the height reserved for the shared toolbar equal to the height of the focused editor's one. */
  $effect(() => {
    const id = app.currentId;
    if (app.sideId === null || id === null) return;
    const tab = app.tabById(id);
    let observer: ResizeObserver | null = null;
    let live = true;
    void tab?.ready.then(() => {
      const header = tab.editor!.getContainer().querySelector<HTMLElement>('.tox-editor-header');
      if (!live || !header) return;
      observer = new ResizeObserver(() => { if (header.offsetHeight) toolbarHeight = header.offsetHeight; });
      observer.observe(header);
    });
    return () => { live = false; observer?.disconnect(); };
  });

  function openTabMenu(id: number, x: number, y: number) {
    const tab = app.tabById(id);
    if (!tab) return;
    menu = {
      x, y,
      items: [
        tab.id === app.sideId
          ? { label: t.closeSide, run: closeSide }
          : { label: t.openRight, run: () => void openRight(tab), disabled: app.tabs.length < 2 },
        { label: t.closeThisTab, run: () => void closeTab(tab.id) },
      ],
    };
  }

  /** A session closes itself when its clean note disappears. */
  function dropClosed() {
    for (const tab of app.tabs) {
      if (!tab.session.path) dropTab(tab);
    }
  }

  /** Opens a note: an already open one is only activated; otherwise in the active or in a new tab. */
  async function openNote(path: string, newTab = false) {
    const open = app.tabs.find((tab) => tab.session.path === path);
    if (open) {
      await activate(open);
      return;
    }
    const current = app.leftTab();
    if (current && !newTab) {
      if (!(await releaseCurrent())) return;
      if (!(await current.session.open(path))) {
        app.message = t.resolveFirst;
        return;
      }
      app.focusRight = false;
    } else {
      const tab: Tab = new Tab(++lastTabId, app.storage!, docRootUrl, () => app.sync());
      app.tabs = [...app.tabs, tab];
      const previous = app.activeId;
      app.activeId = tab.id;
      app.focusRight = false;
      try {
        await tab.ready;
        await tab.session.open(path);
      } catch (e) {
        app.activeId = previous;
        dropTab(tab);
        throw e;
      }
    }
    app.message = null;
  }

  async function closeTab(id: number) {
    await run(async () => {
      const tab = app.tabs.find((t) => t.id === id);
      if (!tab) return;
      if (!(await leave([tab]))) return;
      clearTimeout(tab.autosave);
      const wasActive = tab.id === app.currentId;
      dropTab(tab);
      const next = app.currentTab();
      if (wasActive && next) await activate(next, true);
    });
  }

  /** Moves the tab in front of the one now at `index`. */
  function reorderTab(id: number, index: number) {
    const from = app.tabs.findIndex((tab) => tab.id === id);
    if (from < 0) return;
    const next = [...app.tabs];
    const [tab] = next.splice(from, 1);
    next.splice(index > from ? index - 1 : index, 0, tab);
    app.tabs = next;
    app.sync();
    storeTabs();
  }

  function cycleTab(step: 1 | -1) {
    if (app.tabs.length < 2) return;
    const at = app.tabs.findIndex((tab) => tab.id === app.currentId);
    void activate(app.tabs[(at + step + app.tabs.length) % app.tabs.length], true);
  }

  /** Saves every tab; the first one that cannot be saved is shown. */
  async function saveTabs(which: Tab[] = app.tabs): Promise<boolean> {
    for (const tab of which) {
      if (!(await tab.session.save())) {
        await activate(tab);
        app.message = t.resolveFirst;
        return false;
      }
    }
    return true;
  }

  function askUnsaved(which: Tab[], saveLabel: string, canDiscard: boolean): Promise<UnsavedChoice> {
    return new Promise((resolve) => {
      unsaved = {
        files: which.map((tab) => tab.session.path!), saveLabel, canDiscard,
        done: (choice) => { unsaved = null; resolve(choice); },
      };
    });
  }

  /**
   * Asks before notes are closed or replaced. With autosave they are simply saved; without it the user
   * chooses. Returns false when the action must not go on; 'discard' leaves the changes unwritten.
   */
  async function leave(which: Tab[]): Promise<'saved' | 'discard' | false> {
    const dirty = which.filter((tab) => tab.session.dirty);
    if (!app.autosave.enabled && dirty.length) {
      const choice = await askUnsaved(dirty, dirty.length > 1 ? t.saveAll : t.saveNow, true);
      if (choice === 'cancel') return false;
      if (choice === 'discard') return 'discard';
    }
    do {
      if (!(await saveTabs(which))) return false;
      // Typing may continue while a write is in progress.
    } while (which.some((tab) => tab.session.dirty));
    return 'saved';
  }

  /** Before the left note is replaced by another one. */
  async function releaseCurrent(): Promise<boolean> {
    const current = app.leftTab();
    if (!current || app.autosave.enabled) return true;
    const result = await leave([current]);
    if (result === false) {
      // The tree already shows the entry that was clicked.
      app.selectNote(current.session.path!);
      return false;
    }
    if (result === 'discard') await current.session.discard();
    return true;
  }

  /** Before an operation that works with the files: the notes have to be written first. */
  async function savedFirst(which: Tab[] = app.tabs): Promise<boolean> {
    const dirty = which.filter((tab) => tab.session.dirty);
    if (!app.autosave.enabled && dirty.length && (await askUnsaved(dirty, t.saveAndContinue, false)) !== 'save') return false;
    return saveTabs(which);
  }

  function scheduleSave(tab: Tab) {
    clearTimeout(tab.autosave);
    if (!app.autosave.enabled) return;
    // A conflict is shown by the tab and the banner; no message is needed here.
    tab.autosave = setTimeout(() => void run(async () => { if (app.autosave.enabled) await tab.session.save(); }), app.autosave.seconds * 1000);
  }

  async function applySettings(next: Autosave) {
    settingsOpen = false;
    try {
      await invoke('settings_set_autosave', { ...next });
    } catch (e) {
      app.message = errorText(e);
      return;
    }
    app.autosave = next;
    for (const tab of app.tabs) {
      if (tab.session.dirty) scheduleSave(tab);
      else clearTimeout(tab.autosave);
    }
  }

  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  /** The note in a tab was edited: refresh the status soon and, with autosave, save it after a quiet period. */
  function changed(tab: Tab) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(app.sync, 150);
    scheduleSave(tab);
  }

  // The panel passes the id of its own tab: a field may report its value while another tab is being shown.
  function changeTags(id: number, next: string[]) {
    const tab = app.tabs.find((t) => t.id === id);
    if (!tab) return;
    tab.session.setTags(next);
    app.sync();
    changed(tab);
  }

  function changeProperty(id: number, name: 'author' | 'status', value: string) {
    const tab = app.tabs.find((t) => t.id === id);
    if (!tab) return;
    tab.session.setProperty(name, value);
    app.sync();
    changed(tab);
  }

  /** The author field was left or confirmed. */
  function authorEntered(value: string) {
    if (app.defaultAuthor || !value) return;
    app.defaultAuthor = value;
    void invoke('settings_set_author', { author: value }).catch((e) => (app.message = errorText(e)));
  }

  // All file operations run one after another, so watcher events are handled only after the app's own
  // operation has updated the session (D16).
  let chain: Promise<unknown> = Promise.resolve();
  function run<T>(task: () => Promise<T>): Promise<T | undefined> {
    const next = chain.then(async () => {
      try {
        return await task();
      } catch (e) {
        app.message = errorText(e);
        return undefined;
      } finally {
        dropClosed();
        app.sync();
        storeTabs();
      }
    });
    chain = next;
    return next;
  }

  function ask(q: Omit<Question, 'done'>): Promise<string | null> {
    return new Promise((resolve) => {
      question = { ...q, done: (result) => { question = null; resolve(result); } };
    });
  }

  async function refresh() {
    app.entries = app.storage ? await app.storage.list() : [];
    if (app.storage && (await app.noteIndex.update(app.storage, app.entries))) saveIndexLater();
    app.allTags = app.noteIndex.tags();
    app.statuses = app.noteIndex.statuses();
    // A selected tag that no note has any more could not be unselected.
    const kept = app.tagFilter.filter((tag) => app.allTags.some((a) => fold(a.tag) === fold(tag)));
    if (kept.length !== app.tagFilter.length) app.tagFilter = kept;
    app.indexVersion++;
    if (app.selected && !app.entries.some((e) => e.path === app.selected!.path)) app.selected = null;
  }

  let indexTimer: ReturnType<typeof setTimeout> | undefined;
  function saveIndexLater() {
    clearTimeout(indexTimer);
    const [root, index] = [app.storage!.root, app.noteIndex];
    // The cache only speeds up the next start; a failure is reported but changes nothing else.
    indexTimer = setTimeout(() => void invoke('index_save', { docRoot: root, data: index.serialize() }).catch((e) => (app.message = errorText(e))), 2000);
  }

  let changeTimer: ReturnType<typeof setTimeout> | undefined;
  function onDocRootChange() {
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => void run(async () => {
      await refresh();
      for (const tab of app.tabs) await tab.session.checkExternal();
    }), 200);
  }

  async function restoreTabs() {
    const stored = await invoke<{ tabs: string[]; active: string | null; side: string | null }>('settings_tabs', { docRoot: app.storage!.root });
    const present = new Set(app.entries.map((e) => e.path));
    for (const path of stored.tabs.filter((p) => present.has(p))) {
      try {
        await openNote(path, true);
      } catch (e) {
        app.message = errorText(e);
      }
    }
    const active = app.tabs.find((tab) => tab.session.path === stored.active) ?? app.tabs[0];
    if (!active) return;
    await activate(active);
    const side = app.tabs.find((tab) => tab !== active && tab.session.path === stored.side);
    if (side) {
      await openRight(side);
      await activate(active, true);
    }
  }

  async function openDocRoot(root: string) {
    if (!(await leave(app.tabs))) return;
    const next = await LocalFsStorage.open(root);
    unwatch?.();
    keepStoredTabs = true;
    for (const tab of [...app.tabs]) dropTab(tab);
    app.storage = next;
    app.noteIndex = new NoteIndex();
    app.noteIndex.restore((await invoke<string | null>('index_load', { docRoot: next.root })) ?? '');
    app.query = '';
    app.tagFilter = [];
    app.docRoot = next.root;
    app.selected = null;
    app.expanded.clear();
    app.message = null;
    await refresh();
    unwatch = await next.watch(onDocRootChange);
    await invoke('settings_set_doc_root', { path: next.root });
    try {
      await restoreTabs();
    } finally {
      keepStoredTabs = false;
    }
  }

  async function chooseDocRoot() {
    const root = await openFolderDialog({ directory: true, title: t.chooseDocRoot });
    if (typeof root === 'string') await run(() => openDocRoot(root));
  }

  async function newNote() {
    const dir = app.targetDir();
    const title = await ask({ message: t.noteTitle, value: t.untitled, confirmLabel: t.ok });
    if (title === null) return;
    await run(async () => {
      if (!(await releaseCurrent())) return;
      const path = await createNote(app.storage!, dir, title.trim() || t.untitled, app.defaultAuthor);
      await refresh();
      await openNote(path);
      app.selectNote(path);
      await tick();
      app.leftTab()?.editor?.focus();
    });
  }

  async function newFolder() {
    const dir = app.targetDir();
    const name = await ask({ message: t.folderName, value: '', confirmLabel: t.ok });
    if (name === null) return;
    await run(async () => {
      const path = await createFolder(app.storage!, dir, name);
      await refresh();
      app.reveal(path);
      app.selected = { name, path, kind: 'dir', children: [] };
    });
  }

  /** After a rename or move: updates links, the open note, the selection and the expanded folders. */
  async function relocated(node: TreeNode, to: string) {
    let linkError: unknown = null;
    try {
      await updateLinksAfterMove(app.storage!, node.path, to);
    } catch (e) {
      linkError = e;
    }
    for (const tab of app.tabs) {
      await tab.session.renamed(node.path, to);
      // An open note may link to the moved one.
      await tab.session.checkExternal();
    }
    if (linkError) app.message = errorText(linkError);
    for (const dir of [...app.expanded]) {
      const next = remapPath(dir, node.path, to);
      if (next !== dir) { app.expanded.delete(dir); app.expanded.add(next); }
    }
    if (app.selected) app.selected = { ...app.selected, path: remapPath(app.selected.path, node.path, to) };
    await refresh();
    app.reveal(to);
  }

  async function rename(node = app.selected) {
    if (!node) return;
    const current = entryLabel(node);
    const name = await ask({
      message: t.newName, value: current, confirmLabel: t.rename,
      check: (next) => {
        const problem = next === current ? null : renameProblem(app.entries, node.path, node.kind, next);
        return problem && errorText(problem);
      },
    });
    if (name === null || name === current) return;
    await run(async () => {
      if (!(await savedFirst())) return;
      await relocated(node, await renameEntry(app.storage!, node.path, node.kind, name));
    });
  }

  async function move(node: TreeNode, dir: string) {
    await run(async () => {
      if (!(await savedFirst())) return;
      const to = await moveEntry(app.storage!, node.path, dir);
      if (to !== node.path) await relocated(node, to);
    });
  }

  async function remove() {
    const node = app.selected;
    if (!node) return;
    const inside = app.entries.filter((e) => e.kind === 'file' && e.path.startsWith(`${node.path}/`)).length;
    const hasAssets = node.kind === 'note' && app.entries.some((e) => e.path === assetsDirFor(node.path));
    const lost = !app.autosave.enabled && app.tabs.some((tab) => tab.session.dirty && remapPath(tab.session.path!, node.path, '') !== tab.session.path);
    const text = (node.kind === 'dir' ? t.confirmDeleteFolder(node.name, inside) : t.confirmDeleteNote(node.name, hasAssets))
      + (lost ? ` ${t.unsavedWillBeLost}` : '');
    if ((await ask({ message: text, confirmLabel: t.delete })) === null) return;
    await run(async () => {
      const affected = app.tabs.filter((tab) => remapPath(tab.session.path!, node.path, '') !== tab.session.path);
      // Saving first puts the latest content into the trash; without autosave the last saved one goes there.
      if (app.autosave.enabled && !(await saveTabs(affected))) return;
      await removeEntry(app.storage!, node.path, node.kind);
      for (const tab of affected) dropTab(tab);
      await refresh();
    });
  }

  /** Absolute path in the form of the operating system. */
  function fsPath(path: string): string {
    const root = app.docRoot!.replace(/^\\\\\?\\/, '');
    return root.includes('\\') ? `${root}\\${path.replace(/\//g, '\\')}` : `${root}/${path}`;
  }

  function copyText(text: string) {
    navigator.clipboard.writeText(text).catch(() => (app.message = t.clipboardFailed));
  }

  const folderLabel = (folder: string) => folder || t.docRootFolder;
  const filterFolders = (folders: string[], query: string) => folders.filter((f) => fold(folderLabel(f)).includes(fold(app.query.trim())));

  async function moveTo(node: TreeNode) {
    const parent = dirname(node.path);
    const folders = ['', ...app.entries.filter((e) => e.kind === 'dir').map((e) => e.path)]
      .filter((f) => f !== parent && remapPath(f, node.path, '\n') === f && !f.split('/').some((s) => isHiddenName(s, 'dir')));
    const folder = await new Promise<string | null>((resolve) => {
      folderChoice = { folders, done: (choice) => { folderChoice = null; resolve(choice); } };
    });
    if (folder !== null) await move(node, folder);
  }

  async function paste(dir: string) {
    const source = copied;
    if (!source) return;
    await run(async () => {
      if (!app.entries.some((e) => e.path === source)) {
        app.message = t.copiedMissing(source);
        return;
      }
      // The copy takes what is in the file, so unsaved text goes there first.
      if (!(await savedFirst(app.tabs.filter((tab) => tab.session.path === source)))) return;
      const path = await copyNote(app.storage!, source, dir);
      await refresh();
      app.selectNote(path);
    });
  }

  /** The items that copy where an entry is. */
  const copyPathItems = (path: string): MenuItem[] => [
    { label: t.copyPathFs, run: () => copyText(fsPath(path)) },
    { label: t.copyPathDocRoot, run: () => copyText(path) },
  ];

  function openPathMenu(path: string, x: number, y: number) {
    menu = { x, y, items: [{ label: t.rename, run: () => void rename(noteNode(path)) }, ...copyPathItems(path)] };
  }

  function openMenu(node: TreeNode | null, x: number, y: number) {
    app.selected = node;
    const dir = app.targetDir();
    const create: MenuItem[] = [{ label: t.newNote, run: () => void newNote() }, { label: t.newFolder, run: () => void newFolder() }];
    const pasteItem: MenuItem = { label: t.pasteNote, run: () => void paste(dir), disabled: !copied };
    if (!node) {
      menu = { x, y, items: [...create, pasteItem] };
      return;
    }
    const shared: MenuItem[] = [
      { label: t.rename, run: () => void rename() },
      ...copyPathItems(node.path),
      { label: t.moveTo, run: () => void moveTo(node) },
    ];
    const last: MenuItem = { label: t.delete, run: () => void remove() };
    menu = {
      x, y,
      items: node.kind === 'note'
        ? [{ label: t.openInNewTab, run: () => showNote(node.path, true) }, ...shared,
          { label: t.copyNote, run: () => (copied = node.path) }, pasteItem, last]
        : [...create, ...shared, pasteItem, last],
    };
  }

  function pickNote(): Promise<IndexedNote | null> {
    return new Promise((resolve) => {
      linkChoice = { notes: app.noteIndex.notes, done: (note) => { linkChoice = null; resolve(note); } };
    });
  }

  async function insertNoteLink(tab: Tab) {
    const from = tab.session.path;
    if (!from) return;
    const editor = tab.editor!;
    const bookmark = editor.selection.getBookmark(2, true);
    const note = await pickNote();
    // The note may have been closed or replaced while the dialog was up.
    if (!app.tabs.includes(tab) || tab.session.path !== from) return;
    editor.focus();
    editor.selection.moveToBookmark(bookmark);
    if (!note) return;
    insertLink(editor, relativeHref(from, note.path), note.title);
    changed(tab);
  }

  async function saveImage(tab: Tab, file: File): Promise<string | null> {
    const note = tab.session.path;
    if (!note) return null;
    const src = await run(async () => {
      const asset = await addAsset(app.storage!, note, file.name, file.type, new Uint8Array(await file.arrayBuffer()));
      await refresh();
      return relativeHref(note, asset);
    });
    // Another note may have been opened while the file was being written.
    return src !== undefined && app.tabs.includes(tab) && tab.session.path === note ? src : null;
  }

  async function readImageFile(uri: string): Promise<File | null> {
    try {
      const data = await invoke<ArrayBuffer>('read_dropped_image', { uri });
      const name = decodeURIComponent(uri.slice(uri.lastIndexOf('/') + 1));
      // Rust has checked that the content matches the extension.
      return new File([data], name, { type: imageTypeOfName(name) ?? '' });
    } catch (e) {
      app.message = errorText(e);
      return null;
    }
  }

  function showNote(path: string, newTab = false) {
    void run(async () => {
      await openNote(path, newTab);
      if (app.currentTab()?.session.path === path) app.selectNote(path);
    });
  }

  /** Links in the text are followed with Ctrl+click, which opens a new tab. */
  function followLink(tab: Tab, href: string) {
    if (href.startsWith('#')) {
      const id = href.slice(1);
      const doc = tab.editor!.getDoc();
      (doc.getElementById(id) ?? doc.getElementsByName(id)[0])?.scrollIntoView();
      return;
    }
    if (/^(https?|mailto):/i.test(href)) {
      void openUrl(href).catch((e) => (app.message = errorText(e)));
      return;
    }
    const from = tab.session.path;
    const target = from ? resolveHref(from, href) : null;
    if (!target) app.message = t.linkUnsupported(href);
    else if (!app.entries.some((e) => e.path === target.path)) app.message = t.linkMissing(target.path);
    else if (!isNotePath(target.path)) app.message = t.linkNotNote(target.path);
    else showNote(target.path, true);
  }

  function changeNavigation(next: NavigationState) {
    navigation = next;
    void invoke('settings_set_navigation', { ...next }).catch((e) => (app.message = errorText(e)));
  }

  function changeTagSort(next: TagSort) {
    tagSort = next;
    void invoke('settings_set_tag_sort', { sort: next }).catch((e) => (app.message = errorText(e)));
  }

  function openAppMenu(x: number, y: number) {
    menu = {
      x, y,
      items: [
        { label: t.chooseDocRoot, run: () => void chooseDocRoot() },
        { label: t.settings, run: () => (settingsOpen = true) },
      ],
    };
  }

  async function focusSearch() {
    // A hidden field cannot take the focus.
    navigationPanel?.show();
    await tick();
    const input = document.querySelector<HTMLInputElement>('#search');
    input?.focus();
    input?.select();
  }

  function save() {
    void run(async () => {
      const tab = app.currentTab();
      if (tab && (await saveTabs([tab]))) app.message = null;
    });
  }

  async function saveCopy() {
    await run(async () => {
      const session = app.currentTab()!.session;
      const path = session.path!;
      const dir = dirname(path);
      // '2026-11-28T18:30:00+01:00' → '2026-11-28 1830'
      const iso = isoTimestamp(new Date());
      const stamp = `${iso.slice(0, 10)} ${iso.slice(11, 13)}${iso.slice(14, 16)}`;
      const taken = childNames(await app.storage!.list(), dir);
      const copy = joinDocRootPath(dir, uniqueName(`${noteStem(path)} ${t.conflictCopySuffix(stamp)}.html`, taken));
      await session.saveAs(copy);
      await refresh();
      app.reveal(copy);
      app.message = null;
    });
  }

  function resolve(how: 'discard' | 'overwrite') {
    void run(async () => {
      await app.currentTab()?.session[how]();
      await refresh();
      app.message = null;
    });
  }

  /** A collapsed folder opens when the pointer rests on it. */
  function spring(node: TreeNode | null) {
    const path = node?.kind === 'dir' && !app.expanded.has(node.path) ? node.path : null;
    if (path === springPath) return;
    clearTimeout(springTimer);
    springPath = path;
    if (path) springTimer = setTimeout(() => app.expanded.add(path), 700);
  }

  function endDrag() {
    spring(null);
    drag = null;
  }

  /** The label and the highlight disappear while the pointer is outside the tree. */
  function dragOutside() {
    if (!drag) return;
    spring(null);
    drag = { ...drag, target: null, visible: false };
  }

  const entryLabel = (node: TreeNode) => (node.kind === 'note' ? noteStem(node.path) : node.name);

  const actions: TreeActions = {
    menu: openMenu,
    select(node, newTab) {
      app.selected = node;
      if (node.kind === 'dir') {
        if (!app.expanded.delete(node.path)) app.expanded.add(node.path);
      } else {
        void run(() => openNote(node.path, newTab));
      }
    },
    dragStart(node) { drag = { node, x: 0, y: 0, target: null, visible: false }; },
    dragEnd: endDrag,
    dragOver(e, dir, node) {
      if (!drag) return;
      spring(node);
      const source = drag.node.path;
      const valid = dir !== dirname(source) && remapPath(dir, source, '\n') === dir;
      drag = { node: drag.node, x: e.clientX, y: e.clientY, target: valid ? dir : null, visible: true };
      // Without preventDefault the system shows the forbidden cursor and no drop happens.
      if (!valid) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    },
    drop(dir) {
      const node = drag?.node;
      const valid = drag?.target === dir;
      endDrag();
      if (node && valid) void move(node, dir);
    },
  };

  function onKey(e: KeyboardEvent) {
    if (question || linkChoice || folderChoice || menu || settingsOpen || tagDialogOpen || unsaved || !(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (e.shiftKey && key === 'f') void focusSearch();
    else if (key === 's') save();
    else if (key === 'w' && app.currentId !== null) void closeTab(app.currentId);
    else if (key === 'tab') cycleTab(e.shiftKey ? -1 : 1);
    else return;
    e.preventDefault();
  }

  function treeKey(e: KeyboardEvent) {
    if (e.key === 'F2') void rename();
    if (e.key === 'Delete') void remove();
    if (!(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'c' && app.selected?.kind === 'note') copied = app.selected.path;
    else if (key === 'v' && copied) void paste(app.targetDir());
    else return;
    e.preventDefault();
  }

  function mountEditor(target: HTMLElement, tab: Tab) {
    void (async () => {
      const editor = await createHugeRte(target.appendChild(document.createElement('div')), {
        height: '100%',
        paste: (html) => tab.noteEditor.paste(html),
        checklistLabel: t.checklist,
        placeholder: { label: t.loadRemote, load: () => tab.noteEditor.allowRemote() },
        images: { save: (file) => saveImage(tab, file), read: readImageFile },
        links: { insertLabel: t.insertNoteLink, insert: () => void insertNoteLink(tab), follow: (href) => followLink(tab, href) },
      });
      editor.addShortcut('ctrl+s', t.save, save);
      editor.addShortcut('ctrl+shift+f', t.search, () => { window.focus(); void focusSearch(); });
      // Keys pressed in the editor frame do not reach the window.
      editor.on('keydown', (e) => {
        const key = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && (key === 'w' || key === 'tab')) onKey(e);
      });
      editor.on('input change undo redo ExecCommand AddUndo', () => changed(tab));
      editor.on('focus mousedown input', () => focusPane(tab));
      tab.attach(editor);
    })().catch((e) => (app.message = errorText(e)));
  }

  async function start() {
    app.defaultAuthor = (await invoke<string | null>('settings_author')) ?? '';
    app.autosave = await invoke<Autosave>('settings_autosave');
    navigation = await invoke<NavigationState>('settings_navigation');
    tagSort = await invoke<TagSort>('settings_tag_sort');
    const remembered = await invoke<string | null>('settings_doc_root');
    if (remembered) {
      await run(() => openDocRoot(remembered));
      if (!app.storage) app.message = `${t.docRootUnavailable(remembered)} (${app.message})`;
    }
    ready = true;
  }

  onMount(() => {
    void start().catch((e) => (app.message = errorText(e)));
    // Leaving unsaved text behind is not allowed; a conflict has to be resolved first.
    const closing = getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await run(() => leave(app.tabs)))) event.preventDefault();
    });
    return () => { void closing.then((off) => off()); unwatch?.(); };
  });
</script>

<svelte:window onkeydown={onKey} />

{#snippet action(label: string, Icon: typeof FilePlus, run: () => void, disabled: boolean)}
  <button type="button" onclick={run} {disabled} aria-label={label} title={label}><Icon size={16} /></button>
{/snippet}

{#snippet fileActions()}
  <div class="actions" role="toolbar" aria-label={t.fileActions}>
    {@render action(t.newNote, FilePlus, () => void newNote(), !app.docRoot)}
    {@render action(t.newFolder, FolderPlus, () => void newFolder(), !app.docRoot)}
    {@render action(t.rename, Pencil, () => void rename(), !app.selected)}
    {@render action(t.delete, Trash, () => void remove(), !app.selected)}
    <span class="gap"></span>
    <!-- The tree is hidden while search results are shown. -->
    {@render action(t.expandAll, ChevronsUpDown, app.expandAll, app.results !== null || !app.entries.some((e) => e.kind === 'dir'))}
    {@render action(t.collapseAll, ChevronsDownUp, () => app.expanded.clear(), app.results !== null || !app.expanded.size)}
  </div>
{/snippet}

<div class="app">
  <Navigation bind:this={navigationPanel} state={navigation} change={changeNavigation} menu={openAppMenu}
    menuDisabled={!ready} menuTitle={app.docRoot ?? ''} dragOutside={() => dragOutside()}>
    {#if app.docRoot}
      <SearchPanel bind:query={app.query} bind:selected={app.tagFilter} tags={app.allTags} results={app.results} openPath={app.openPath} open={showNote} actions={fileActions} chooseTags={() => (tagDialogOpen = true)} />
    {:else}
      {@render fileActions()}
    {/if}
    <!-- Clicking empty space selects the DocRoot; dropping there moves an entry to it. -->
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div
      class="tree"
      class:hidden={app.results !== null}
      onkeydown={treeKey}
      onclick={(e) => { if (e.target === e.currentTarget) app.selected = null; }}
      oncontextmenu={(e) => { e.preventDefault(); if (app.docRoot) openMenu(null, e.clientX, e.clientY); }}
      class:over={drag?.target === ''}
      ondragover={(e) => actions.dragOver(e, '', null)}
      ondrop={(e) => { e.preventDefault(); actions.drop(''); }}
    >
      <Tree nodes={app.tree} selected={app.selected?.path ?? null} openPath={app.openPath} expanded={app.expanded} dropTarget={drag?.target ?? null} {actions} />
      {#if app.docRoot && app.tree.length === 0}<p class="hint">{t.emptyDocRoot}</p>{/if}
    </div>
  </Navigation>
  <main>
    {#if app.tabViews.length}
      <TabBar tabs={app.tabViews} active={app.activeId} side={app.sideId} current={app.currentId} menu={openTabMenu} activate={(id) => { const tab = app.tabs.find((t) => t.id === id); if (tab) void activate(tab, true); }} close={(id) => void closeTab(id)} reorder={reorderTab} />
    {/if}
    <div class="bar">
      <button type="button" onclick={save} disabled={!app.openPath}>{t.save}</button>
      <span class="status">
        {#if app.openPath}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="path" title={t.pathHint} ondblclick={() => void rename(noteNode(app.openPath!))}
            oncontextmenu={(e) => { e.preventDefault(); openPathMenu(app.openPath!, e.clientX, e.clientY); }}>{app.openPath}</span>
          — {app.dirty ? t.unsaved : t.saved}
        {/if}
      </span>
      {#if app.sideId !== null}
        <button type="button" class="push" aria-pressed={app.locked} class:on={app.locked} onclick={app.toggleLock}>{app.locked ? '🔒' : '🔓'} {t.lockScroll}</button>
        <button type="button" onclick={closeSide}>{t.closeSide}</button>
      {/if}
    </div>
    {#if app.openPath && app.canTag}
      {#each [{ id: app.currentId!, path: app.openPath }] as shown (`${shown.id}:${shown.path}`)}
        <PropertiesPanel bind:open={propertiesOpen} properties={app.properties} tags={app.tags} statuses={app.statuses}
          changeTags={(next) => changeTags(shown.id, next)} change={(name, value) => changeProperty(shown.id, name, value)} {authorEntered} />
      {/each}
    {/if}
    {#if app.openPath && app.blocked}
      <div class="banner" role="status">
        <span>{t.remoteBlocked}</span>
        <button type="button" onclick={() => app.currentTab()?.noteEditor.allowRemote()}>{t.loadRemote}</button>
      </div>
    {/if}
    {#if app.conflict}
      <div class="banner" role="alert">
        <span>{app.conflict === 'deleted' ? t.conflictDeleted : t.conflictModified}</span>
        <button type="button" onclick={saveCopy}>{t.saveCopy}</button>
        <button type="button" onclick={() => resolve('overwrite')}>{app.conflict === 'deleted' ? t.restore : t.overwrite}</button>
        <button type="button" onclick={() => resolve('discard')}>{t.discard}</button>
      </div>
    {/if}
    {#if app.message}
      <div class="banner" role="status">
        <span>{app.message}</span>
        <button type="button" onclick={() => (app.message = null)}>{t.close}</button>
      </div>
    {/if}
    <!-- While two notes are shown, the toolbar of the focused editor stretches over both of them. -->
    <div class="editor-area" class:split={app.sideId !== null} bind:clientWidth={areaWidth}
      style:--split="{split}%" style:--area="{areaWidth}px" style:--toolbar="{toolbarHeight}px" style:--right-start="{(areaWidth * split) / 100 + 3}px">
      <!-- Hidden editors stay in place: moving an editor frame in the page would reload it. -->
      {#each app.mounted as tab (tab.id)}
        <div class="editor" class:hidden={tab.id !== app.activeId && tab.id !== app.sideId} class:right={tab.id === app.sideId}
          class:focused={tab.id === app.currentId} use:mountEditor={tab}></div>
      {/each}
      {#if app.sideId !== null}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="divider" class:resizing
          onpointerdown={(e) => { resizing = true; e.currentTarget.setPointerCapture(e.pointerId); }}
          onpointermove={dragDivider} onpointerup={() => (resizing = false)} onpointercancel={() => (resizing = false)}></div>
        <!-- Editor frames would swallow the pointer while the divider is being dragged. -->
        {#if resizing}<div class="shield"></div>{/if}
      {/if}
      {#if !app.openPath}<p class="hint placeholder">{app.docRoot ? t.noNote : t.noDocRoot}</p>{/if}
    </div>
    {#if app.openPath}<LinksPanel backlinks={app.backlinks} broken={app.brokenLinks} orphans={app.orphans} open={showNote} />{/if}
  </main>
</div>

{#if question}
  <Dialog {...question} />
{/if}
{#if drag?.visible}
  <div class="drag-label" class:invalid={drag.target === null} style:left="{drag.x + 14}px" style:top="{drag.y + 14}px">
    {entryLabel(drag.node)}{#if drag.target !== null}&nbsp;→ {folderLabel(drag.target)}{:else}&nbsp;⃠{/if}
  </div>
{/if}
{#if tagDialogOpen}
  <TagDialog tags={app.allTags} selected={app.tagFilter} sort={tagSort} changeSort={changeTagSort}
    apply={(next) => { app.tagFilter = next; tagDialogOpen = false; }} cancel={() => (tagDialogOpen = false)} />
{/if}
{#if settingsOpen}
  <SettingsDialog autosave={app.autosave} save={(next) => void applySettings(next)} cancel={() => (settingsOpen = false)} />
{/if}
{#if unsaved}
  <UnsavedDialog {...unsaved} />
{/if}
{#if menu}
  <ContextMenu {...menu} close={() => (menu = null)} />
{/if}
{#if folderChoice}
  <PickerDialog items={folderChoice.folders} filter={filterFolders} key={(f) => f} label={folderLabel}
    title={t.moveTo} placeholder={t.searchFolder} done={folderChoice.done} />
{/if}
{#if linkChoice}
  <PickerDialog items={linkChoice.notes} filter={searchNotes} key={(n) => n.path} label={(n) => n.title} detail={(n) => n.path}
    title={t.searchNotes} placeholder={t.searchNotes} done={linkChoice.done} />
{/if}

<style>
  .app { display: flex; height: 100%; }
  main { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 8px; }
  .actions { display: flex; gap: 2px; padding: 0 8px 4px; }
  .actions button { display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; }
  .actions .gap { flex: 1; }
  .tree { flex: 1; overflow: auto; }
  .tree.hidden { display: none; }
  .tree.over { outline: 2px solid #3b7dd8; outline-offset: -2px; }
  .drag-label { position: fixed; z-index: 3000; pointer-events: none; padding: 2px 8px; border-radius: 4px; background: #24364f; color: #fff; font-size: 13px; white-space: nowrap; }
  .drag-label.invalid { background: #8a2c2c; }
  .status { color: #555; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* A double click must open the dialog, not select a word. */
  .path { user-select: none; cursor: default; }
  .banner { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 6px 8px; background: #fff3cd; }
  .editor-area { flex: 1; position: relative; min-height: 0; }
  .editor { position: absolute; inset: 0; }
  .editor.hidden { visibility: hidden; }
  .split .editor { right: auto; width: calc(var(--split) - 3px); }
  .split .editor.right { left: var(--right-start); right: 0; width: auto; }
  .split .editor.focused { z-index: 2; }
  .split .editor :global(.tox-hugerte) { position: relative; overflow: visible !important; box-sizing: border-box; padding-top: var(--toolbar); }
  .split .editor :global(.tox-editor-container) { position: static !important; }
  .split .editor :global(.tox-editor-header) { display: none !important; }
  .split .editor.focused :global(.tox-editor-header) { display: block !important; position: absolute !important; top: 0; left: 0; width: var(--area); }
  .split .editor.right.focused :global(.tox-editor-header) { left: calc(-1 * var(--right-start) - 1px); }
  .split .editor :global(.tox-edit-area__iframe) { border-top: 2px solid transparent; }
  .split .editor.focused :global(.tox-edit-area__iframe) { border-top-color: #3b7dd8; }
  .divider { position: absolute; top: var(--toolbar); bottom: 0; left: calc(var(--split) - 3px); width: 6px; z-index: 3; cursor: col-resize; background: #d0d4d9; touch-action: none; }
  .divider:hover, .divider.resizing { background: #3b7dd8; }
  .shield { position: absolute; inset: 0; z-index: 2; cursor: col-resize; }
  .push { margin-left: auto; }
  button.on { background: #dbe7f5; }
  .hint { color: #777; padding: 0 12px; }
  .placeholder { position: absolute; top: 0; left: 0; }
</style>
