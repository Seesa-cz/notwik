// One tab of the main window: its own HugeRTE editor and note session, so undo history and caret survive switching.
import { NoteSession, type Storage } from '@notwik/core';
import type { Editor } from 'hugerte';
import { NoteEditor } from './editor/note-editor';

export class Tab {
  readonly noteEditor: NoteEditor;
  readonly session: NoteSession;
  /** Set once HugeRTE is initialized; `ready` resolves at the same moment. */
  editor: Editor | null = null;
  /** Cached dirty flag so UI refreshes do not serialize untouched editors. */
  dirty = false;
  readonly ready: Promise<void>;
  autosave: ReturnType<typeof setTimeout> | undefined;
  private resolveReady!: () => void;

  constructor(readonly id: number, storage: Storage, docRootUrl: string, onBlockedChange: () => void) {
    this.noteEditor = new NoteEditor(onBlockedChange, docRootUrl);
    this.session = new NoteSession(storage, this.noteEditor);
    this.ready = new Promise((resolve) => { this.resolveReady = resolve; });
  }

  attach(editor: Editor): void {
    this.editor = editor;
    this.noteEditor.attach(editor);
    this.resolveReady();
  }

  dispose(): void {
    clearTimeout(this.autosave);
    // An autosave task queued before the tab was closed still holds this tab.
    this.session.detach();
    this.editor?.remove();
  }
}
