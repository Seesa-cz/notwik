// Keeps a SemanticIndex in step with the notes: full sync at startup, then single notes as they change (spec T88, "Client behaviour").
import { forEachLimit, IO_CONCURRENCY } from './concurrency';
import { formatFor } from './note-format';
import type { SemanticIndex, SemanticNote } from './semantic';
import type { Storage, StorageEntry } from './storage';
import { containingFolder, isDocumentPath, noteStem } from './paths';

const BATCH_NOTES = 50;
const BATCH_CHARS = 1_500_000;

export const stampOf = (e: StorageEntry) => `${e.modified}:${e.size}`;

export class SemanticSync {
  /** `excluded`: DocRoot folders whose notes stay out of the service (T141); the service drops the ones it already has at the next syncAll. */
  constructor(private storage: Storage, private index: SemanticIndex, private excluded: readonly string[] = []) {}

  /** Uploads what the service does not know or knows in another version, in batches; returns the number of notes uploaded. */
  async syncAll(entries: StorageEntry[], progress?: (done: number, total: number) => void): Promise<number> {
    const notes = entries.filter((e) => e.kind === 'file' && isDocumentPath(e.path) && !e.path.split('/').some((p) => p.startsWith('.')) && !containingFolder(e.path, this.excluded));
    const stamps = new Map(notes.map((e) => [e.path, stampOf(e)]));
    const { stale } = await this.index.sync([...stamps].map(([path, stamp]) => ({ path, stamp })));
    progress?.(0, stale.length);
    let batch: SemanticNote[] = [];
    let chars = 0;
    let done = 0;
    const send = async () => {
      if (!batch.length) return;
      await this.index.upsert(batch);
      done += batch.length;
      batch = [];
      chars = 0;
      progress?.(done, stale.length);
    };
    // Read and parse stale notes in bounded parallel windows so I/O pipelines without holding all files in RAM.
    for (let offset = 0; offset < stale.length; offset += BATCH_NOTES) {
      const slice = stale.slice(offset, offset + BATCH_NOTES);
      const readNotes = new Array<SemanticNote | null>(slice.length).fill(null);
      await forEachLimit(slice, IO_CONCURRENCY, async (path, idx) => {
        readNotes[idx] = await this.read(path, stamps.get(path)!);
      });
      for (const note of readNotes) {
        if (!note) continue;
        batch.push(note);
        chars += note.chunks.reduce((n, c) => n + c.text.length, 0);
        if (batch.length >= BATCH_NOTES || chars >= BATCH_CHARS) await send();
      }
    }
    await send();
    return done;
  }

  /** Uploads one changed note; a note without content is removed, one in an excluded folder is not uploaded. */
  async upsert(entry: StorageEntry): Promise<void> {
    if (containingFolder(entry.path, this.excluded)) return this.index.remove([entry.path]);
    const note = await this.read(entry.path, stampOf(entry));
    if (note) await this.index.upsert([note]);
  }

  remove(paths: string[]): Promise<void> {
    return this.index.remove(paths);
  }

  private async read(path: string, stamp: string): Promise<SemanticNote | null> {
    const format = formatFor(path);
    if (!format) return null;
    let content: string;
    try {
      content = await this.storage.readText(path);
    } catch {
      return null; // Removed meanwhile or not UTF-8: the next sync decides.
    }
    try {
      if (format.readSemantic) {
        const { title, tags, chunks } = format.readSemantic(path, content);
        return { path, stamp, title, tags, chunks };
      }
      const info = format.read(path, content);
      return { path, stamp, title: info.title, tags: info.tags, chunks: format.chunks(content) };
    } catch {
      // A note that cannot be parsed must not stop the others (T194); without chunks the service drops its older version.
      return { path, stamp, title: noteStem(path), tags: [], chunks: [] };
    }
  }
}
