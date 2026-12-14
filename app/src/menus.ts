// Context menus of the main window: tree entries, the note bar path, tabs and the App menu.
import { containingFolder, type TreeNode } from '@notwik/core';
import { WEB } from './platform';
import { noteNode, type AppState } from './app-state.svelte';
import type { Dialogs } from './dialogs.svelte';
import type { DocRoot } from './doc-root';
import type { FileOps } from './file-ops';
import { t } from './i18n';
import type { Tabs } from './tabs';
import type { MenuItem } from './ui/types';

export class Menus {
  /** `showNote` opens a note from the tree, the search results or a link. */
  constructor(
    private readonly app: AppState,
    private readonly dialogs: Dialogs,
    private readonly tabs: Tabs,
    private readonly docRoot: DocRoot,
    private readonly fileOps: FileOps,
    private readonly showNote: (path: string, newTab: boolean) => void,
  ) {}

  /** Checkbox item of a folder: leave it out of the semantic search (T141, T143); checked and disabled when a parent folder is left out. */
  private excludeItem(path: string): MenuItem {
    const list = this.app.semanticExclude;
    const by = containingFolder(path, list);
    const inherited = by !== null && by.toLowerCase() !== path.toLowerCase();
    return {
      // The text shows the state of the folder (no check mark); a click switches it.
      label: by === null ? t.semanticFolderOn : t.semanticFolderOff,
      disabled: inherited,
      title: inherited ? t.semanticExcludedBy(by) : undefined,
      run: () => void this.fileOps.setSemanticSearch([path], by !== null),
    };
  }

  openTabMenu = (id: number, x: number, y: number) => {
    const tab = this.app.tabById(id);
    if (!tab) return;
    this.dialogs.menu = {
      x, y,
      items: [
        tab.id === this.app.sideId
          ? { label: t.closeSide, run: this.tabs.closeSide }
          : { label: t.openRight, run: () => void this.tabs.openRight(tab), disabled: this.app.tabs.length < 2 },
        { label: t.closeThisTab, run: () => void this.tabs.closeTab(tab.id) },
      ],
    };
  };

  /** The items that copy where an entry is. */
  private copyPathItems(path: string): MenuItem[] {
    return [
      { label: t.copyPathFs, run: () => this.fileOps.copyText(this.fileOps.fsPath(path)) },
      { label: t.copyPathDocRoot, run: () => this.fileOps.copyText(path) },
    ];
  }

  openPathMenu = (path: string, x: number, y: number) => {
    const node = noteNode(path);
    this.dialogs.menu = { x, y, items: [...(node.readOnly ? [] : [{ label: t.rename, run: () => void this.fileOps.rename(node) }]), ...this.copyPathItems(path)] };
  };

  /** Menu of a tree entry; `node` null = empty space of the tree (the DocRoot). */
  openMenu = (node: TreeNode | null, x: number, y: number) => {
    const fileOps = this.fileOps;
    this.app.selected = node;
    const dir = this.app.targetDir();
    const create: MenuItem[] = [{ label: t.newNote, run: () => void fileOps.newNote() }, { label: t.newFolder, run: () => void fileOps.newFolder() }];
    const pasteItem: MenuItem = { label: t.pasteNote, run: () => void fileOps.paste(dir), disabled: !fileOps.copied };
    if (!node) {
      this.dialogs.menu = { x, y, items: [...create, pasteItem] };
      return;
    }
    // A Markdown note is only opened (T145).
    if (node.readOnly) {
      this.dialogs.menu = { x, y, items: [{ label: t.openInNewTab, run: () => this.showNote(node.path, true) }, ...this.copyPathItems(node.path)] };
      return;
    }
    const shared: MenuItem[] = [
      { label: t.rename, run: () => void fileOps.rename() },
      ...this.copyPathItems(node.path),
      { label: t.moveTo, run: () => void fileOps.moveTo(node) },
    ];
    const last: MenuItem = { label: t.delete, run: () => void fileOps.remove() };
    this.dialogs.menu = {
      x, y,
      items: node.kind === 'note'
        ? [{ label: t.openInNewTab, run: () => this.showNote(node.path, true) }, ...shared,
          { label: t.copyNote, run: () => (fileOps.copied = node.path) }, pasteItem, last]
        : [...create, { label: t.editFolderText, run: () => void fileOps.editFolderText(node) }, this.excludeItem(node.path), ...shared, pasteItem, last],
    };
  };

  openAppMenu = (x: number, y: number) => {
    this.dialogs.menu = {
      x, y,
      items: [
        // The web version has one DocRoot on the server.
        ...(WEB ? [] : [{ label: t.chooseDocRoot, run: () => void this.docRoot.chooseDocRoot() }]),
        { label: t.trash, disabled: !this.app.docRoot, run: () => (this.dialogs.trashOpen = true) },
        { label: t.settings, run: () => (this.dialogs.settingsOpen = true) },
        { label: t.about, run: () => (this.dialogs.aboutOpen = true) },
      ],
    };
  };
}
