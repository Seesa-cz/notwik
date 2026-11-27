// Editor side of the open note: remote content stays blocked until the user allows it for the current view (D11).
import { blockRemote, restoreRemote, sanitizeBody, type EditorPort } from '@notwik/core';
import type { Editor } from 'hugerte';

export class NoteEditor implements EditorPort {
  private editor: Editor | null = null;
  private allowed = false;
  /** True while the shown note has remote content that is not loaded. */
  blocked = false;

  constructor(private onBlockedChange: () => void) {}

  attach(editor: Editor): void {
    this.editor = editor;
    // Covers content inserted later, e.g. through the source code dialog or the image dialog.
    editor.on('BeforeSetContent', (e) => { e.content = this.filter(e.content); });
  }

  /** For pasted HTML: copies from the editor carry the prefix, which the sanitizer would reject. */
  paste(html: string): string {
    return this.filter(sanitizeBody(restoreRemote(html)));
  }

  load(body: string): void {
    this.allowed = false;
    this.setBlocked(false);
    this.editor!.setContent(body);
    this.editor!.undoManager.clear();
  }

  getBody(): string {
    return restoreRemote(this.editor!.getContent());
  }

  allowRemote(): void {
    const body = this.getBody();
    this.allowed = true;
    this.setBlocked(false);
    this.editor!.setContent(body);
  }

  private filter(html: string): string {
    if (this.allowed) return html;
    const result = blockRemote(html);
    if (result.blocked) this.setBlocked(true);
    return result.html;
  }

  private setBlocked(value: boolean): void {
    if (this.blocked === value) return;
    this.blocked = value;
    this.onBlockedChange();
  }
}
