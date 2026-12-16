// One tab of the main window: its own HugeRTE editor and note session, so undo history and caret survive switching.
// Restored background tabs stay lazy (unmounted) until first shown, saving RAM and startup time.
import { NoteSession, remapPath, type Storage } from '@notwik/core';
import type { Editor } from 'hugerte';
import { NoteEditor } from './editor/note-editor';

export class Tab {
  readonly noteEditor: NoteEditor;
  readonly session: NoteSession;
  /** Set once HugeRTE is initialized; `ready` resolves at the same moment. */
  editor: Editor | null = null;
  /** True once this tab's editor container should be mounted in the DOM. */
  mounted: boolean;
  /** Path of a restored tab that has not been loaded into HugeRTE yet; cleared once opened. */
  lazyPath: string | null;
  /** Cached dirty flag so UI refreshes do not serialize untouched editors. */
  dirty = false;
  readonly ready: Promise<void>;
  autosave: ReturnType<typeof setTimeout> | undefined;
  /** In-flight lazy materialization promise, to coalesce concurrent activations. */
  materializing: Promise<void> | null = null;
  private resolveReady!: () => void;

  constructor(
    readonly id: number,
    storage: Storage,
    docRootUrl: string,
    onBlockedChange: () => void,
    options: { mounted?: boolean; lazyPath?: string | null } = {},
  ) {
    this.mounted = options.mounted ?? true;
    this.lazyPath = options.lazyPath ?? null;
    this.noteEditor = new NoteEditor(onBlockedChange, docRootUrl);
    this.session = new NoteSession(storage, this.noteEditor);
    this.ready = new Promise((resolve) => { this.resolveReady = resolve; });
  }

  /** DocRoot path of the note in this tab (loaded or still lazy). */
  get path(): string | null {
    return this.session.path ?? this.lazyPath;
  }

  remapLazy(from: string, to: string): void {
    if (this.lazyPath) this.lazyPath = remapPath(this.lazyPath, from, to);
  }

  attach(editor: Editor): void {
    this.editor = editor;
    this.noteEditor.attach(editor);
    this.resolveReady();
  }

  dispose(): void {
    clearTimeout(this.autosave);
    this.lazyPath = null;
    // An autosave task queued before the tab was closed still holds this tab.
    this.session.detach();
    this.editor?.remove();
  }
}
