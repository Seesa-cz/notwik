<!-- Main window: DocRoot tree on the left, HugeRTE editor on the right. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { convertFileSrc, invoke } from '@tauri-apps/api/core';
  import { open as openFolderDialog } from '@tauri-apps/plugin-dialog';
  import type { Editor } from 'hugerte';
  import {
    NoteIndex, NoteSession, fold, addAsset, assetsDirFor, buildTree, removeEntry, isNotePath, relativeHref, resolveHref, updateLinksAfterMove, type IndexedNote, type SearchHit, createFolder, createNote, dirname, joinDocRootPath, moveEntry, remapPath, renameEntry,
    uniqueName, type Conflict, type NoteProperties, type StorageEntry, type TreeNode,
  } from '@notwik/core';
  import { createHugeRte } from './editor/hugerte-setup';
  import { insertLink } from './editor/links';
  import { NoteEditor } from './editor/note-editor';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { errorText, t } from './i18n/cs';
  import { LocalFsStorage } from './storage/local-fs';
  import Dialog from './ui/Dialog.svelte';
  import LinkDialog from './ui/LinkDialog.svelte';
  import LinksPanel from './ui/LinksPanel.svelte';
  import PropertiesPanel from './ui/PropertiesPanel.svelte';
  import SearchPanel from './ui/SearchPanel.svelte';
  import Tree, { type TreeActions } from './ui/Tree.svelte';

  /** Quiet time after the last change before the note is saved (D12). */
  const AUTOSAVE_MS = 2000;

  interface Question { message: string; value?: string; confirmLabel: string; done: (result: string | null) => void }

  let storage: LocalFsStorage | null = null;
  let session: NoteSession | null = null;
  let editor: Editor | null = null;
  const noteEditor = new NoteEditor(() => (blocked = noteEditor.blocked), convertFileSrc('', 'docroot'));
  let unwatch: (() => void) | null = null;
  let dragged: TreeNode | null = null;
  let noteIndex = new NoteIndex();

  let ready = $state(false);
  let docRoot = $state<string | null>(null);
  let entries = $state.raw<StorageEntry[]>([]);
  let tree = $derived(buildTree(entries));
  let selected = $state.raw<TreeNode | null>(null);
  const expanded = new SvelteSet<string>();
  let openPath = $state<string | null>(null);
  let dirty = $state(false);
  let conflict = $state<Conflict>(null);
  let blocked = $state(false);
  let tags = $state.raw<string[]>([]);
  let canTag = $state(false);
  let properties = $state.raw<NoteProperties>({ author: '', status: '', created: '', modified: '' });
  let statuses = $state.raw<string[]>([]);
  let propertiesOpen = $state(true);
  /** Author of new notes; remembered from the first author the user fills in. */
  let defaultAuthor = '';
  let backlinks = $state.raw<IndexedNote[]>([]);
  let brokenLinks = $state.raw<string[]>([]);
  let orphans = $state.raw<string[]>([]);
  let linkChoice = $state.raw<{ notes: IndexedNote[]; done: (note: IndexedNote | null) => void } | null>(null);
  let message = $state<string | null>(null);
  let query = $state('');
  let tagFilter = $state.raw<string[]>([]);
  let allTags = $state.raw<{ tag: string; count: number }[]>([]);
  /** Bumped when the index changes, so that the results are recomputed. */
  let indexVersion = $state(0);
  let results = $derived.by<SearchHit[] | null>(() => {
    void indexVersion;
    return query.trim() || tagFilter.length ? noteIndex.search(query, tagFilter) : null;
  });
  let question = $state.raw<Question | null>(null);

  function sync() {
    openPath = session?.path ?? null;
    dirty = session?.dirty ?? false;
    conflict = session?.conflict ?? null;
    tags = session?.tags ?? [];
    canTag = session?.canTag ?? false;
    properties = session?.properties ?? { author: '', status: '', created: '', modified: '' };
    backlinks = openPath ? noteIndex.backlinks(openPath) : [];
    brokenLinks = openPath ? noteIndex.broken(openPath) : [];
    orphans = openPath ? noteIndex.orphans(openPath) : [];
  }

  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  /** The note was edited: refresh the status soon and save after a quiet period. */
  function changed() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, 150);
    clearTimeout(autosaveTimer);
    // A conflict is shown by the banner; no message is needed here.
    autosaveTimer = setTimeout(() => void run(async () => { await session?.save(); }), AUTOSAVE_MS);
  }

  function changeTags(next: string[]) {
    session!.setTags(next);
    sync();
    changed();
  }

  function changeProperty(name: 'author' | 'status', value: string) {
    session!.setProperty(name, value);
    sync();
    changed();
  }

  /** The author field was left or confirmed. */
  function authorEntered(value: string) {
    if (defaultAuthor || !value) return;
    defaultAuthor = value;
    void invoke('settings_set_author', { author: value }).catch((e) => (message = errorText(e)));
  }

  // All file operations run one after another, so watcher events are handled only after the app's own
  // operation has updated the session (D16).
  let chain: Promise<unknown> = Promise.resolve();
  function run<T>(task: () => Promise<T>): Promise<T | undefined> {
    const next = chain.then(async () => {
      try {
        return await task();
      } catch (e) {
        message = errorText(e);
        return undefined;
      } finally {
        sync();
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
    entries = storage ? await storage.list() : [];
    if (storage && (await noteIndex.update(storage, entries))) saveIndexLater();
    allTags = noteIndex.tags();
    statuses = noteIndex.statuses();
    // A selected tag that no note has any more could not be unselected.
    const kept = tagFilter.filter((tag) => allTags.some((a) => fold(a.tag) === fold(tag)));
    if (kept.length !== tagFilter.length) tagFilter = kept;
    indexVersion++;
    if (selected && !entries.some((e) => e.path === selected!.path)) selected = null;
  }

  let indexTimer: ReturnType<typeof setTimeout> | undefined;
  function saveIndexLater() {
    clearTimeout(indexTimer);
    const [root, index] = [storage!.root, noteIndex];
    // The cache only speeds up the next start; a failure is reported but changes nothing else.
    indexTimer = setTimeout(() => void invoke('index_save', { docRoot: root, data: index.serialize() }).catch((e) => (message = errorText(e))), 2000);
  }

  let changeTimer: ReturnType<typeof setTimeout> | undefined;
  function onDocRootChange() {
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => void run(async () => {
      await refresh();
      await session!.checkExternal();
    }), 200);
  }

  async function saveOpen(): Promise<boolean> {
    const saved = await session!.save();
    if (!saved) message = t.resolveFirst;
    return saved;
  }

  async function openDocRoot(root: string) {
    if (session && !(await saveOpen())) return;
    const next = await LocalFsStorage.open(root);
    unwatch?.();
    storage = next;
    noteIndex = new NoteIndex();
    noteIndex.restore((await invoke<string | null>('index_load', { docRoot: next.root })) ?? '');
    query = '';
    tagFilter = [];
    session = new NoteSession(next, noteEditor);
    noteEditor.load('', '');
    docRoot = next.root;
    selected = null;
    expanded.clear();
    message = null;
    await refresh();
    unwatch = await next.watch(onDocRootChange);
    await invoke('settings_set_doc_root', { path: next.root });
  }

  async function chooseDocRoot() {
    const root = await openFolderDialog({ directory: true, title: t.chooseDocRoot });
    if (typeof root === 'string') await run(() => openDocRoot(root));
  }

  const targetDir = () => (selected ? (selected.kind === 'dir' ? selected.path : dirname(selected.path)) : '');

  function reveal(path: string) {
    for (let dir = dirname(path); dir; dir = dirname(dir)) expanded.add(dir);
  }

  async function openNote(path: string) {
    if (!(await session!.open(path))) message = t.resolveFirst;
    else message = null;
  }

  async function newNote() {
    const dir = targetDir();
    const title = await ask({ message: t.noteTitle, value: t.untitled, confirmLabel: t.ok });
    if (title === null) return;
    await run(async () => {
      if (!(await saveOpen())) return;
      const path = await createNote(storage!, dir, title.trim() || t.untitled, defaultAuthor);
      await refresh();
      reveal(path);
      selected = { name: path.slice(path.lastIndexOf('/') + 1), path, kind: 'note', children: [] };
      await openNote(path);
      editor!.focus();
    });
  }

  async function newFolder() {
    const dir = targetDir();
    const name = await ask({ message: t.folderName, value: '', confirmLabel: t.ok });
    if (name === null) return;
    await run(async () => {
      const path = await createFolder(storage!, dir, name);
      await refresh();
      reveal(path);
      selected = { name, path, kind: 'dir', children: [] };
    });
  }

  /** After a rename or move: updates links, the open note, the selection and the expanded folders. */
  async function relocated(node: TreeNode, to: string) {
    let linkError: unknown = null;
    try {
      await updateLinksAfterMove(storage!, node.path, to);
    } catch (e) {
      linkError = e;
    }
    await session!.renamed(node.path, to);
    // The open note may link to the moved one.
    await session!.checkExternal();
    if (linkError) message = errorText(linkError);
    for (const dir of [...expanded]) {
      const next = remapPath(dir, node.path, to);
      if (next !== dir) { expanded.delete(dir); expanded.add(next); }
    }
    if (selected) selected = { ...selected, path: remapPath(selected.path, node.path, to) };
    await refresh();
    reveal(to);
  }

  async function rename() {
    const node = selected;
    if (!node) return;
    const current = node.kind === 'note' ? node.name.replace(/\.html?$/i, '') : node.name;
    const name = await ask({ message: t.newName, value: current, confirmLabel: t.rename });
    if (name === null || name === current) return;
    await run(async () => {
      if (!(await saveOpen())) return;
      await relocated(node, await renameEntry(storage!, node.path, node.kind, name));
    });
  }

  async function move(node: TreeNode, dir: string) {
    await run(async () => {
      if (!(await saveOpen())) return;
      const to = await moveEntry(storage!, node.path, dir);
      if (to !== node.path) await relocated(node, to);
    });
  }

  async function remove() {
    const node = selected;
    if (!node) return;
    const inside = entries.filter((e) => e.kind === 'file' && e.path.startsWith(`${node.path}/`)).length;
    const hasAssets = node.kind === 'note' && entries.some((e) => e.path === assetsDirFor(node.path));
    const text = node.kind === 'dir' ? t.confirmDeleteFolder(node.name, inside) : t.confirmDeleteNote(node.name, hasAssets);
    if ((await ask({ message: text, confirmLabel: t.delete })) === null) return;
    await run(async () => {
      const affectsOpen = session!.path !== null && remapPath(session!.path, node.path, '') !== session!.path;
      // Saving first puts the latest content into the trash.
      if (affectsOpen && !(await saveOpen())) return;
      await removeEntry(storage!, node.path, node.kind);
      if (affectsOpen) session!.close();
      await refresh();
    });
  }

  function pickNote(): Promise<IndexedNote | null> {
    return new Promise((resolve) => {
      linkChoice = { notes: noteIndex.notes, done: (note) => { linkChoice = null; resolve(note); } };
    });
  }

  async function insertNoteLink() {
    const from = openPath;
    if (!from) return;
    const bookmark = editor!.selection.getBookmark(2, true);
    const note = await pickNote();
    // The open note may have changed while the dialog was up.
    if (session!.path !== from) return;
    editor!.focus();
    editor!.selection.moveToBookmark(bookmark);
    if (!note) return;
    insertLink(editor!, relativeHref(from, note.path), note.title);
    changed();
  }

  async function saveImage(file: File): Promise<string | null> {
    const note = openPath;
    if (!note) return null;
    const src = await run(async () => {
      const asset = await addAsset(storage!, note, file.name, file.type, new Uint8Array(await file.arrayBuffer()));
      await refresh();
      return relativeHref(note, asset);
    });
    // Another note may have been opened while the file was being written.
    return src !== undefined && session!.path === note ? src : null;
  }

  async function readImageFile(uri: string): Promise<File | null> {
    try {
      const data = await invoke<ArrayBuffer>('read_dropped_image', { uri });
      const name = decodeURIComponent(uri.slice(uri.lastIndexOf('/') + 1));
      const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
      const type = ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
      return new File([data], name, { type });
    } catch (e) {
      message = errorText(e);
      return null;
    }
  }

  function showNote(path: string) {
    reveal(path);
    selected = { name: path.slice(path.lastIndexOf('/') + 1), path, kind: 'note', children: [] };
    void run(() => openNote(path));
  }

  function followLink(href: string) {
    if (href.startsWith('#')) {
      const id = href.slice(1);
      (editor!.getDoc().getElementById(id) ?? editor!.getDoc().getElementsByName(id)[0])?.scrollIntoView();
      return;
    }
    if (/^(https?|mailto):/i.test(href)) {
      void openUrl(href).catch((e) => (message = errorText(e)));
      return;
    }
    const target = openPath ? resolveHref(openPath, href) : null;
    if (!target) message = t.linkUnsupported(href);
    else if (!entries.some((e) => e.path === target.path)) message = t.linkMissing(target.path);
    else if (!isNotePath(target.path)) message = t.linkNotNote(target.path);
    else showNote(target.path);
  }

  function focusSearch() {
    const input = document.querySelector<HTMLInputElement>('#search');
    input?.focus();
    input?.select();
  }

  function save() {
    void run(async () => { if (await saveOpen()) message = null; });
  }

  async function saveCopy() {
    await run(async () => {
      const path = session!.path!;
      const dir = dirname(path);
      const stem = path.slice(path.lastIndexOf('/') + 1).replace(/\.html?$/i, '');
      const d = new Date();
      const two = (n: number) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}`;
      const taken = (await storage!.list()).filter((e) => dirname(e.path) === dir).map((e) => e.path.slice(e.path.lastIndexOf('/') + 1));
      const copy = joinDocRootPath(dir, uniqueName(`${stem} ${t.conflictCopySuffix(stamp)}.html`, taken));
      await session!.saveAs(copy);
      await refresh();
      reveal(copy);
      message = null;
    });
  }

  function resolve(how: 'discard' | 'overwrite') {
    void run(async () => {
      await session![how]();
      await refresh();
      message = null;
    });
  }

  const actions: TreeActions = {
    select(node) {
      selected = node;
      if (node.kind === 'dir') {
        if (!expanded.delete(node.path)) expanded.add(node.path);
      } else {
        void run(() => openNote(node.path));
      }
    },
    dragStart(node) { dragged = node; },
    drop(dir) {
      const node = dragged;
      dragged = null;
      if (node) void move(node, dir);
    },
  };

  function onKey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      focusSearch();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (session) save();
    }
  }

  function treeKey(e: KeyboardEvent) {
    if (e.key === 'F2') void rename();
    if (e.key === 'Delete') void remove();
  }

  function mountEditor(target: HTMLElement) {
    void (async () => {
      editor = await createHugeRte(target.appendChild(document.createElement('div')), {
        height: '100%',
        paste: (html) => noteEditor.paste(html),
        checklistLabel: t.checklist,
        placeholder: { label: t.loadRemote, load: () => noteEditor.allowRemote() },
        images: { save: saveImage, read: readImageFile },
        links: { insertLabel: t.insertNoteLink, insert: () => void insertNoteLink(), follow: followLink },
      });
      noteEditor.attach(editor);
      editor.addShortcut('ctrl+s', t.save, save);
      editor.addShortcut('ctrl+shift+f', t.search, () => { window.focus(); focusSearch(); });
      editor.on('input change undo redo ExecCommand AddUndo', changed);
      defaultAuthor = (await invoke<string | null>('settings_author')) ?? '';
      const remembered = await invoke<string | null>('settings_doc_root');
      if (remembered) {
        await run(() => openDocRoot(remembered));
        if (!storage) message = `${t.docRootUnavailable(remembered)} (${message})`;
      }
      ready = true;
    })();
  }

  onMount(() => {
    // Leaving unsaved text behind is not allowed; a conflict has to be resolved first.
    const closing = getCurrentWindow().onCloseRequested(async (event) => {
      if (session && !(await run(saveOpen))) event.preventDefault();
    });
    return () => { void closing.then((off) => off()); unwatch?.(); };
  });
</script>

<svelte:window onkeydown={onKey} />

<div class="app">
  <aside>
    <div class="bar">
      <button type="button" onclick={chooseDocRoot} disabled={!ready} title={docRoot ?? ''}>{t.chooseDocRoot}</button>
    </div>
    <div class="bar">
      <button type="button" onclick={newNote} disabled={!docRoot}>{t.newNote}</button>
      <button type="button" onclick={newFolder} disabled={!docRoot}>{t.newFolder}</button>
      <button type="button" onclick={rename} disabled={!selected}>{t.rename}</button>
      <button type="button" onclick={remove} disabled={!selected}>{t.delete}</button>
    </div>
    {#if docRoot}
      <SearchPanel bind:query bind:selected={tagFilter} tags={allTags} {results} {openPath} open={showNote} />
    {/if}
    <!-- Clicking empty space selects the DocRoot; dropping there moves an entry to it. -->
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div
      class="tree"
      class:hidden={results !== null}
      onkeydown={treeKey}
      onclick={(e) => { if (e.target === e.currentTarget) selected = null; }}
      ondragover={(e) => e.preventDefault()}
      ondrop={(e) => { e.preventDefault(); actions.drop(''); }}
    >
      <Tree nodes={tree} selected={selected?.path ?? null} {openPath} {expanded} {actions} />
      {#if docRoot && tree.length === 0}<p class="hint">{t.emptyDocRoot}</p>{/if}
    </div>
  </aside>
  <main>
    <div class="bar">
      <button type="button" onclick={save} disabled={!openPath}>{t.save}</button>
      <span class="status">{openPath ? `${openPath} — ${dirty ? t.unsaved : t.saved}` : ''}</span>
    </div>
    {#if openPath && canTag}
      {#key openPath}
        <PropertiesPanel bind:open={propertiesOpen} {properties} {tags} {statuses} {changeTags} change={changeProperty} {authorEntered} />
      {/key}
    {/if}
    {#if openPath && blocked}
      <div class="banner" role="status">
        <span>{t.remoteBlocked}</span>
        <button type="button" onclick={() => noteEditor.allowRemote()}>{t.loadRemote}</button>
      </div>
    {/if}
    {#if conflict}
      <div class="banner" role="alert">
        <span>{conflict === 'deleted' ? t.conflictDeleted : t.conflictModified}</span>
        <button type="button" onclick={saveCopy}>{t.saveCopy}</button>
        <button type="button" onclick={() => resolve('overwrite')}>{conflict === 'deleted' ? t.restore : t.overwrite}</button>
        <button type="button" onclick={() => resolve('discard')}>{t.discard}</button>
      </div>
    {/if}
    {#if message}
      <div class="banner" role="status">
        <span>{message}</span>
        <button type="button" onclick={() => (message = null)}>{t.close}</button>
      </div>
    {/if}
    <div class="editor-area">
      <div class="editor" class:hidden={!openPath} use:mountEditor></div>
      {#if !openPath}<p class="hint placeholder">{docRoot ? t.noNote : t.noDocRoot}</p>{/if}
    </div>
    {#if openPath}<LinksPanel {backlinks} broken={brokenLinks} {orphans} open={showNote} />{/if}
  </main>
</div>

{#if question}
  <Dialog {...question} />
{/if}
{#if linkChoice}
  <LinkDialog {...linkChoice} />
{/if}

<style>
  .app { display: grid; grid-template-columns: 280px 1fr; height: 100%; }
  aside { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid #d0d4d9; background: #f7f8fa; }
  main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 8px; }
  .tree { flex: 1; overflow: auto; }
  .tree.hidden { display: none; }
  .status { color: #555; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .banner { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 6px 8px; background: #fff3cd; }
  .editor-area { flex: 1; position: relative; min-height: 0; }
  .editor { position: absolute; inset: 0; }
  .editor.hidden { visibility: hidden; }
  .hint { color: #777; padding: 0 12px; }
  .placeholder { position: absolute; top: 0; left: 0; }
</style>
