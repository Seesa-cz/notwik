// Editor side of the open note: remote content stays blocked until allowed for the current view (D11);
// relative images are shown through the DocRoot URL and saved unchanged.
import { blockRemote, dirname, localizeImages, normalizeColors, restoreRemote, sanitizeBody, unlocalizeImages, type EditorPort } from '@notwik/core';
import type { Editor } from 'hugerte';
import { lightPalette } from '../theme';

export class NoteEditor implements EditorPort {
  private editor: Editor | null = null;
  private allowed = false;
  private path = '';
  /** load() is setting content its caller has sanitized already. */
  private loading = false;
  /** True while the shown note has remote content that is not loaded. */
  blocked = false;

  /** `docRootUrl` serves the DocRoot to the webview and ends with '/'. */
  constructor(private onBlockedChange: () => void, private docRootUrl: string) {}

  attach(editor: Editor): void {
    this.editor = editor;
    // Covers content inserted later, e.g. through the source code dialog or the image dialog. A whole new content that does not come
    // from load() was typed in the source code dialog, so it is sanitized like a paste (T191).
    editor.on('BeforeSetContent', (e) => {
      const typed = !this.loading && !e.selection && e.format !== 'raw';
      e.content = this.filter(typed ? sanitizeBody(this.original(e.content)) : e.content);
    });
  }

  /** For pasted HTML: copies from the editor carry the prefix, which the sanitizer would reject; inline colors become palette classes (D43). */
  paste(html: string): string {
    return this.filter(normalizeColors(sanitizeBody(this.original(html)), lightPalette()).html);
  }

  load(body: string, path: string, readOnly = false): void {
    this.path = path;
    this.allowed = false;
    this.setBlocked(false);
    this.loading = true;
    try { this.editor!.setContent(body); } finally { this.loading = false; }
    this.editor!.undoManager.clear();
    // A Markdown note is shown, not edited (T145).
    if (this.editor!.mode.isReadOnly() !== readOnly) this.editor!.mode.set(readOnly ? 'readonly' : 'design');
    // Its toolbar would only show disabled buttons.
    const header = this.editor!.getContainer().querySelector<HTMLElement>('.tox-editor-header');
    if (header) header.style.display = readOnly ? 'none' : '';
  }

  getBody(): string {
    return this.original(this.editor!.getContent());
  }

  relocate(path: string): void {
    const body = this.getBody();
    const moved = dirname(path) !== dirname(this.path);
    this.path = path;
    if (!moved) return;
    this.editor!.setContent(body);
    // Older undo steps carry URLs of the previous folder.
    this.editor!.undoManager.clear();
  }

  allowRemote(): void {
    const body = this.getBody();
    this.allowed = true;
    this.setBlocked(false);
    this.editor!.setContent(body);
  }

  /** Editor HTML → what belongs into the file. */
  private original(html: string): string {
    return restoreRemote(unlocalizeImages(html, this.path, this.docRootUrl));
  }

  /** File or inserted HTML → what the editor shows; applying it twice changes nothing. */
  private filter(html: string): string {
    let out = unlocalizeImages(html, this.path, this.docRootUrl);
    if (!this.allowed) {
      // Blocking comes first: the DocRoot URL itself is http on Windows.
      const result = blockRemote(out);
      if (result.blocked) this.setBlocked(true);
      out = result.html;
    }
    return localizeImages(out, this.path, this.docRootUrl);
  }

  private setBlocked(value: boolean): void {
    if (this.blocked === value) return;
    this.blocked = value;
    this.onBlockedChange();
  }
}
