// Editors of the tabs: HugeRTE mounting with its shortcuts, note links (insert, follow), images written as
// assets, and opening a note from the tree, search results or a link.
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { addAsset, imageTypeOfName, isDocumentPath, relativeHref, resolveHref } from '@notwik/core';
import type { AppState } from './app-state.svelte';
import type { Dialogs } from './dialogs.svelte';
import type { DocRoot } from './doc-root';
import { createHugeRte } from './editor/hugerte-setup';
import { insertLink } from './editor/links';
import { t } from './i18n';
import type { Queue } from './queue';
import type { Saving } from './saving';
import type { Tab } from './tab';
import type { Tabs } from './tabs';

/** Window keys the editor frame has to pass on, since its key events do not reach the window. */
export interface WindowKeys {
  onKey(e: KeyboardEvent): void;
  focusSearch(): Promise<void>;
}

export class Editors {
  constructor(
    private readonly app: AppState,
    private readonly dialogs: Dialogs,
    private readonly queue: Queue,
    private readonly tabs: Tabs,
    private readonly saving: Saving,
    private readonly docRoot: DocRoot,
    private readonly keys: WindowKeys,
  ) {}

  private async insertNoteLink(tab: Tab) {
    const from = tab.session.path;
    if (!from) return;
    const editor = tab.editor!;
    const bookmark = editor.selection.getBookmark(2, true);
    const note = await this.dialogs.pickNote(this.app.noteIndex.notes);
    // The note may have been closed or replaced while the dialog was up.
    if (!this.app.tabs.includes(tab) || tab.session.path !== from) return;
    editor.focus();
    editor.selection.moveToBookmark(bookmark);
    if (!note) return;
    insertLink(editor, relativeHref(from, note.path), note.title);
    this.saving.changed(tab);
  }

  private async saveImage(tab: Tab, file: File): Promise<string | null> {
    const note = tab.session.path;
    if (!note) return null;
    const src = await this.queue.run(async () => {
      const asset = await addAsset(this.app.storage!, note, file.name, file.type, new Uint8Array(await file.arrayBuffer()));
      await this.docRoot.refresh();
      return relativeHref(note, asset);
    });
    // Another note may have been opened while the file was being written.
    return src !== undefined && this.app.tabs.includes(tab) && tab.session.path === note ? src : null;
  }

  private readImageFile = async (uri: string): Promise<File | null> => {
    try {
      const data = await invoke<ArrayBuffer>('read_dropped_image', { uri });
      const name = decodeURIComponent(uri.slice(uri.lastIndexOf('/') + 1));
      // Rust has checked that the content matches the extension.
      return new File([data], name, { type: imageTypeOfName(name) ?? '' });
    } catch (e) {
      this.app.report(e);
      return null;
    }
  };

  showNote = (path: string, newTab = false) => {
    void this.queue.run(async () => {
      await this.tabs.openNote(path, newTab);
      if (this.app.currentTab()?.session.path === path) this.app.selectNote(path);
    });
  };

  /** Links in the text are followed with Ctrl+click, which opens a new tab. */
  private followLink(tab: Tab, href: string) {
    const app = this.app;
    if (href.startsWith('#')) {
      const id = href.slice(1);
      const doc = tab.editor!.getDoc();
      (doc.getElementById(id) ?? doc.getElementsByName(id)[0])?.scrollIntoView();
      return;
    }
    if (/^(https?|mailto):/i.test(href)) {
      void openUrl(href).catch(app.report);
      return;
    }
    const from = tab.session.path;
    const target = from ? resolveHref(from, href) : null;
    if (!target) app.message = t.linkUnsupported(href);
    else if (!app.entries.some((e) => e.path === target.path)) app.message = t.linkMissing(target.path);
    else if (!isDocumentPath(target.path)) app.message = t.linkNotNote(target.path);
    else this.showNote(target.path, true);
  }

  /** Svelte action: creates the HugeRTE editor of `tab` inside `target`. */
  mountEditor = (target: HTMLElement, tab: Tab) => {
    void (async () => {
      const editor = await createHugeRte(target.appendChild(document.createElement('div')), {
        height: '100%',
        paste: (html) => tab.noteEditor.paste(html),
        checklistLabel: t.checklist,
        code: {
          inlineCode: t.inlineCode,
          codeBlock: t.codeBlock,
          language: t.codeLanguage,
          plainText: t.plainText,
          copy: t.copyCode,
          copied: t.codeCopied,
        },
        placeholder: { label: t.loadRemote, load: () => tab.noteEditor.allowRemote() },
        images: { save: (file) => this.saveImage(tab, file), read: this.readImageFile },
        links: { insertLabel: t.insertNoteLink, insert: () => void this.insertNoteLink(tab), follow: (href) => this.followLink(tab, href) },
      });
      editor.addShortcut('ctrl+s', t.save, this.saving.save);
      editor.addShortcut('ctrl+shift+f', t.search, () => { window.focus(); void this.keys.focusSearch(); });
      // Keys pressed in the editor frame do not reach the window.
      editor.on('keydown', (e) => {
        const key = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && (key === 'w' || key === 'tab' || key === 'p')) this.keys.onKey(e);
      });
      editor.on('input change undo redo ExecCommand AddUndo', () => this.saving.changed(tab));
      editor.on('focus mousedown input', () => this.tabs.focusPane(tab));
      tab.attach(editor);
    })().catch(this.app.report);
  };
}
