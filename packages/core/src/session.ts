// State of the open note: dirty tracking, save, and reaction to changes made outside the app (D16).
import type { NoteSnapshot } from './content-diff';
import { isoTimestamp, readMeta, readProperties, readTags, readTitle, setMeta, setTags, type NoteProperties } from './meta';
import { joinNote, splitNote, type NoteParts } from './note';
import { sanitizeBody } from './sanitize';
import { noteStem, remapPath } from './paths';
import { formatFor, type NoteInfo } from './note-format';
import type { Storage } from './storage';

export interface EditorPort {
  /** Replaces the content of the note at `path` and forgets the undo history; `readOnly` = the note cannot be edited (Markdown, T145). */
  load(body: string, path: string, readOnly?: boolean): void;
  /** The shown note moved; the content stays, relative references now resolve from `path`. */
  relocate(path: string): void;
  getBody(): string;
}

/** Set when the file changed or disappeared while the editor holds unsaved changes. */
export type Conflict = 'modified' | 'deleted' | null;

export interface ConflictVersions {
  path: string;
  disk: NoteSnapshot;
  local: NoteSnapshot;
}

interface OpenNote {
  path: string;
  /** prefix may hold pending tag and property changes. */
  parts: NoteParts;
  /** Head part as it is in the file. */
  savedPrefix: string;
  /** File content as last read or written by the app. */
  disk: string;
  /** Editor body right after loading or saving; the editor re-serializes, so this is not `parts.body`. */
  baseline: string;
  /** Set for a read-only note (Markdown): what its format read; it is never written. */
  readOnly?: NoteInfo;
}

const hasHead = (prefix: string) => /<\/head\s*>/i.test(prefix);

/** Applies the user-editable metadata of `from` to `onto`; equal values keep their bytes. */
function carryMeta(from: string, onto: string): string {
  let out = onto;
  const tags = readTags(from);
  if (tags.join() !== readTags(out).join()) out = setTags(out, tags);
  for (const name of ['author', 'status'] as const) {
    const value = readMeta(from, name);
    if (value !== readMeta(out, name)) out = setMeta(out, name, value);
  }
  return out;
}

export class NoteSession {
  private note: OpenNote | null = null;
  conflict: Conflict = null;

  constructor(private storage: Storage, private editor: EditorPort, private now: () => Date = () => new Date()) {}

  get path(): string | null {
    return this.note?.path ?? null;
  }

  get dirty(): boolean {
    const note = this.note;
    return note !== null && !note.readOnly && (note.parts.prefix !== note.savedPrefix || this.editor.getBody() !== note.baseline);
  }

  get tags(): string[] {
    if (this.note?.readOnly) return this.note.readOnly.tags;
    return this.note ? readTags(this.note.parts.prefix) : [];
  }

  get properties(): NoteProperties {
    if (this.note?.readOnly) return this.note.readOnly.properties;
    return readProperties(this.note?.parts.prefix ?? '');
  }

  /** True for a note the app only shows (Markdown, T145). */
  get readOnly(): boolean {
    return !!this.note?.readOnly;
  }

  /** A file without a <head> has no place for tags and properties. */
  get canTag(): boolean {
    return hasHead(this.note?.parts.prefix ?? '');
  }

  /** Changes the tags in memory; they are written by the next save. */
  setTags(tags: string[]): void {
    if (!this.note || !this.canTag) return;
    this.note.parts = { ...this.note.parts, prefix: setTags(this.note.parts.prefix, tags) };
  }

  /** Changes a property in memory; it is written by the next save. The dates are set by the app only. */
  setProperty(name: 'author' | 'status', value: string): void {
    if (!this.note || !this.canTag || value === this.properties[name]) return;
    this.note.parts = { ...this.note.parts, prefix: setMeta(this.note.parts.prefix, name, value) };
  }

  /** Opens another note, saving the current one first. Returns false when a conflict prevents leaving it. */
  async open(path: string): Promise<boolean> {
    if (path === this.path) return true;
    const content = await this.storage.readText(path);
    // Loop: typing may continue while a write is in progress; nothing awaits between the last check and show().
    while (this.dirty) {
      if (!(await this.save())) return false;
    }
    this.show(path, content);
    return true;
  }

  /**
   * The editor is going away: the session forgets the note, so that nothing is written from it any more. A removed editor reads
   * as empty, and a save after that would replace the note with an empty body (T106).
   */
  detach(): void {
    this.note = null;
    this.conflict = null;
  }

  close(): void {
    this.note = null;
    this.conflict = null;
    this.editor.load('', '');
  }

  /**
   * Writes unsaved changes. Returns false when they could not be saved because of a conflict;
   * the file is re-checked first, so a missed watcher event never causes a silent overwrite.
   */
  async save(): Promise<boolean> {
    if (!this.note) return true;
    if (this.conflict) {
      await this.checkExternal();
      return !this.conflict;
    }
    if (!this.dirty) return true;
    const current = await this.readCurrent(this.note.path);
    if (current !== this.note.disk) {
      this.conflict = current === null ? 'deleted' : 'modified';
      return false;
    }
    const { path, disk } = this.note;
    try {
      await this.write(path, disk);
    } catch (e) {
      // Somebody else was faster between the check and the write; any other failure is reported.
      const now = await this.readCurrent(path);
      if (now === disk) throw e;
      this.conflict = now === null ? 'deleted' : 'modified';
      return false;
    }
    return true;
  }

  /** Call after any change in the DocRoot. Writes made by the app match `disk` and are ignored. */
  async checkExternal(): Promise<void> {
    const note = this.note;
    if (!note) return;
    const current = await this.readCurrent(note.path);
    if (current === note.disk) {
      this.conflict = null;
    } else if (this.dirty) {
      this.conflict = current === null ? 'deleted' : 'modified';
    } else if (current === null) {
      this.close();
    } else {
      this.show(note.path, current);
    }
  }

  /** Conflict resolution: drop the editor changes and take what is on disk. */
  async discard(): Promise<void> {
    if (!this.note) return;
    const current = await this.readCurrent(this.note.path);
    if (current === null) this.close();
    else this.show(this.note.path, current);
  }

  /** Conflict resolution: write the editor content over the file (recreates a deleted one). */
  async overwrite(): Promise<void> {
    if (this.note) await this.write(this.note.path);
  }

  /** Conflict resolution: write the editor content to `path` (a free name) and continue there. */
  async saveAs(path: string): Promise<void> {
    if (this.note) await this.write(path, '');
  }

  /**
   * Returns the file version on disk and the unsaved editor version for comparing a `'modified'` conflict (T127);
   * returns null and updates `conflict` if the file was deleted or reverted meanwhile.
   */
  async conflictVersions(): Promise<ConflictVersions | null> {
    const note = this.note;
    if (!note || note.readOnly) return null;
    const current = await this.readCurrent(note.path);
    if (current === null) {
      this.conflict = 'deleted';
      return null;
    }
    if (current === note.disk) {
      this.conflict = null;
      return null;
    }
    const diskParts = splitNote(current);
    const fallbackTitle = noteStem(note.path);
    return {
      path: note.path,
      disk: {
        title: readTitle(diskParts.prefix) || fallbackTitle,
        tags: readTags(diskParts.prefix),
        properties: readProperties(diskParts.prefix),
        body: sanitizeBody(diskParts.body),
      },
      local: {
        title: readTitle(note.parts.prefix) || fallbackTitle,
        tags: readTags(note.parts.prefix),
        properties: readProperties(note.parts.prefix),
        body: sanitizeBody(this.editor.getBody()),
      },
    };
  }

  /**
   * The open note, or a folder above it, was renamed or moved by the app. The editor keeps its content
   * and history unless the file body changed too (relative links of a moved note were rewritten).
   */
  async renamed(from: string, to: string): Promise<void> {
    if (!this.note) return;
    const path = remapPath(this.note.path, from, to);
    if (path === this.note.path) return;
    const content = await this.storage.readText(path);
    if (this.note.readOnly) {
      this.editor.relocate(path);
      this.show(path, content);
      return;
    }
    const parts = splitNote(content);
    this.editor.relocate(path);
    if (parts.body !== splitNote(this.note.disk).body) {
      // Keeping the editor content would undo the rewrite on the next save.
      const bodyDirty = this.editor.getBody() !== this.note.baseline;
      this.note = { ...this.note, path };
      if (bodyDirty) this.conflict = 'modified';
      else this.show(path, content);
      return;
    }
    const savedPrefix = parts.prefix;
    // Metadata edited while the rename was running stays pending.
    if (this.note.parts.prefix !== this.note.savedPrefix) parts.prefix = carryMeta(this.note.parts.prefix, parts.prefix);
    this.note = { ...this.note, path, parts, savedPrefix, disk: content };
  }

  private show(path: string, content: string): void {
    const format = formatFor(path);
    if (format?.readOnly) {
      this.editor.load(sanitizeBody(format.html(content)), path, true);
      const parts = { prefix: '', body: '', suffix: '' };
      this.note = { path, parts, savedPrefix: '', disk: content, baseline: this.editor.getBody(), readOnly: format.read(path, content) };
      this.conflict = null;
      return;
    }
    const parts = splitNote(content);
    this.editor.load(sanitizeBody(parts.body), path, false);
    this.note = { path, parts, savedPrefix: parts.prefix, disk: content, baseline: this.editor.getBody() };
    this.conflict = null;
  }

  /** `expected`: what the file must still contain ('' = nothing there); without it the file is replaced whatever it has. */
  private async write(path: string, expected?: string): Promise<void> {
    const body = this.editor.getBody();
    const before = this.note!.parts.prefix;
    const dirty = !this.note!.readOnly && (before !== this.note!.savedPrefix || body !== this.note!.baseline);
    const stamped = dirty && hasHead(before) ? setMeta(before, 'modified', isoTimestamp(this.now())) : before;
    const parts = { ...this.note!.parts, prefix: stamped, body };
    const content = joinNote(parts);
    await this.storage.writeText(path, content, expected);
    if (path !== this.note!.path) this.editor.relocate(path);
    // Metadata may have changed while writing; keep it pending.
    const current = this.note!.parts.prefix;
    const prefix = current === before ? stamped : carryMeta(current, stamped);
    this.note = { path, parts: { ...parts, prefix }, savedPrefix: parts.prefix, disk: content, baseline: body };
    this.conflict = null;
  }

  /** null = the file does not exist; other read errors are thrown. */
  private async readCurrent(path: string): Promise<string | null> {
    try {
      return await this.storage.readText(path);
    } catch (e) {
      if ((await this.storage.list()).some((entry) => entry.path === path)) throw e;
      return null;
    }
  }
}
