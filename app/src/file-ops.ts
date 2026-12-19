// File operations of the tree and the note bar: create, rename, move, delete, copy and paste. After a rename or
// move the links, open tabs, selection and expanded folders follow the entry.
import { tick } from 'svelte';
import {
  assetsDirFor, copyNote, createFolder, createNote, dirname, fold, isHiddenName, moveEntry, noteStem, remapPath,
  readFolderMeta, removeEntry, renameEntry, renameProblem, updateLinksAfterMove, writeFolderMeta, type TreeNode,
} from '@notwik/core';
import type { AppState } from './app-state.svelte';
import type { Dialogs } from './dialogs.svelte';
import type { DocRoot } from './doc-root';
import { errorText, language, t } from './i18n';
import type { Queue } from './queue';
import type { Saving } from './saving';
import type { Tabs } from './tabs';

/** Name of an entry as the tree shows it. */
export const entryLabel = (node: TreeNode) => (node.kind === 'note' ? noteStem(node.path) : node.name);
export const folderLabel = (folder: string) => folder || t.docRootFolder;
export const filterFolders = (folders: string[], query: string) => folders.filter((f) => fold(folderLabel(f)).includes(fold(query.trim())));

export class FileOps {
  /** Note remembered by "copy"; pasting works only inside the app. */
  copied: string | null = null;

  constructor(
    private readonly app: AppState,
    private readonly dialogs: Dialogs,
    private readonly queue: Queue,
    private readonly tabs: Tabs,
    private readonly saving: Saving,
    private readonly docRoot: DocRoot,
  ) {}

  newNote = async () => {
    const app = this.app;
    const dir = app.targetDir();
    const title = await this.dialogs.ask({ message: t.noteTitle, value: t.untitled, confirmLabel: t.create });
    if (title === null) return;
    await this.queue.run(async () => {
      if (!(await this.saving.releaseCurrent())) return;
      const path = await createNote(app.storage!, dir, title.trim() || t.untitled, app.defaultAuthor, new Date(), language);
      await this.docRoot.refresh();
      await this.tabs.openNote(path);
      app.selectNote(path);
      await tick();
      app.leftTab()?.editor?.focus();
    });
  };

  newFolder = async () => {
    const app = this.app;
    const dir = app.targetDir();
    const ans = await this.dialogs.askWithDetail({
      message: t.folderName, value: '', detailLabel: t.categoryDescription, confirmLabel: t.create,
    });
    if (ans === null) return;
    await this.queue.run(async () => {
      const path = await createFolder(app.storage!, dir, ans.value);
      if (ans.detail.trim()) await writeFolderMeta(app.storage!, path, { description: ans.detail });
      await this.docRoot.refresh();
      app.reveal(path);
      app.selected = { name: ans.value.trim(), path, kind: 'dir', children: [] };
    });
  };

  /** Edits the description of a category (D57), kept as `description` in its .notwik.yaml (T143, T173). */
  editFolderText = async (node: TreeNode) => {
    const storage = this.app.storage!;
    const text = await this.dialogs.ask({
      message: t.folderTextTitle(folderLabel(node.path)), value: (await readFolderMeta(storage, node.path)).description, multiline: true, confirmLabel: t.saveText,
    });
    if (text === null) return;
    await this.queue.run(() => writeFolderMeta(storage, node.path, { description: text })).catch(this.app.report);
  };

  /** Turns the semantic search of categories on or off (`semantic_search` in their .notwik.yaml, T143, T173); the refresh picks it up. */
  setSemanticSearch = (dirs: string[], on: boolean) => this.queue.run(async () => {
    for (const dir of dirs) await writeFolderMeta(this.app.storage!, dir, { semanticSearch: on });
    await this.docRoot.refresh();
  }).catch(this.app.report);

  /** After a rename or move: updates links, the open note, the selection and the expanded folders. */
  private async relocated(node: TreeNode, to: string) {
    const app = this.app;
    let linkError: unknown = null;
    try {
      await updateLinksAfterMove(app.storage!, node.path, to);
    } catch (e) {
      linkError = e;
    }
    for (const tab of app.tabs) {
      if (tab.lazyPath !== null) {
        tab.remapLazy(node.path, to);
        continue;
      }
      await tab.session.renamed(node.path, to);
      // An open note may link to the moved one.
      await tab.session.checkExternal();
    }
    if (linkError) app.report(linkError);
    for (const dir of [...app.expanded]) {
      const next = remapPath(dir, node.path, to);
      if (next !== dir) { app.expanded.delete(dir); app.expanded.add(next); }
    }
    if (app.selected) app.selected = { ...app.selected, path: remapPath(app.selected.path, node.path, to) };
    await this.docRoot.refresh();
    app.reveal(to);
  }

  /** Renames the given entry, the selected one by default. */
  rename = async (node = this.app.selected) => {
    if (!node || node.readOnly) return;
    const current = entryLabel(node);
    const name = await this.dialogs.ask({
      message: t.newName, value: current, confirmLabel: t.rename,
      check: (next) => {
        const problem = next === current ? null : renameProblem(this.app.entries, node.path, node.kind, next, this.app.storage?.root);
        return problem && errorText(problem);
      },
    });
    if (name === null || name === current) return;
    await this.queue.run(async () => {
      if (!(await this.saving.savedFirst())) return;
      await this.relocated(node, await renameEntry(this.app.storage!, node.path, node.kind, name));
    });
  };

  move = async (node: TreeNode, dir: string) => {
    await this.queue.run(async () => {
      if (!(await this.saving.savedFirst())) return;
      const to = await moveEntry(this.app.storage!, node.path, dir);
      if (to !== node.path) await this.relocated(node, to);
    });
  };

  /** Deletes the selected entry after confirmation. */
  remove = async () => {
    const app = this.app;
    const node = app.selected;
    if (!node || node.readOnly) return;
    const inside = app.entries.filter((e) => e.kind === 'file' && e.path.startsWith(`${node.path}/`)).length;
    const hasAssets = node.kind === 'note' && app.entries.some((e) => e.path === assetsDirFor(node.path));
    const lost = !app.autosave.enabled && app.tabs.some((tab) => tab.mounted && tab.session.dirty && remapPath(tab.path!, node.path, '') !== tab.path);
    const text = (node.kind === 'dir' ? t.confirmDeleteFolder(node.name, inside) : t.confirmDeleteNote(node.name, hasAssets))
      + (lost ? ` ${t.unsavedWillBeLost}` : '');
    if ((await this.dialogs.ask({ message: text, confirmLabel: t.delete })) === null) return;
    await this.queue.run(async () => {
      const affected = app.tabs.filter((tab) => tab.path && remapPath(tab.path, node.path, '') !== tab.path);
      // Saving first puts the latest content into the trash; without autosave the last saved one goes there.
      if (app.autosave.enabled && !(await this.saving.saveTabs(affected))) return;
      await removeEntry(app.storage!, node.path, node.kind);
      for (const tab of affected) this.tabs.dropTab(tab);
      await this.docRoot.refresh();
    });
  };

  /** Absolute path in the form of the operating system. */
  fsPath = (path: string): string => {
    const root = this.app.docRoot!.replace(/^\\\\\?\\/, '');
    return root.includes('\\') ? `${root}\\${path.replace(/\//g, '\\')}` : `${root}/${path}`;
  };

  copyText = (text: string) => {
    navigator.clipboard.writeText(text).catch(() => (this.app.message = t.clipboardFailed));
  };

  /** Asks for the target folder, then moves. */
  moveTo = async (node: TreeNode) => {
    const parent = dirname(node.path);
    const folders = ['', ...this.app.entries.filter((e) => e.kind === 'dir').map((e) => e.path)]
      .filter((f) => f !== parent && remapPath(f, node.path, '\n') === f && !f.split('/').some((s) => isHiddenName(s, 'dir')));
    const folder = await this.dialogs.pickFolder(folders, t.moveTo);
    if (folder !== null) await this.move(node, folder);
  };

  paste = async (dir: string) => {
    const app = this.app;
    const source = this.copied;
    if (!source) return;
    await this.queue.run(async () => {
      if (!app.entries.some((e) => e.path === source)) {
        app.message = t.copiedMissing(source);
        return;
      }
      // The copy takes what is in the file, so unsaved text goes there first.
      if (!(await this.saving.savedFirst(app.tabs.filter((tab) => tab.session.path === source)))) return;
      const path = await copyNote(app.storage!, source, dir);
      await this.docRoot.refresh();
      app.selectNote(path);
    });
  };
}
