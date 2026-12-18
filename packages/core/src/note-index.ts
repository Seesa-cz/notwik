// In-memory index of all notes: links, backlinks, assets, search data; can be saved to and restored from a cache.
import { forEachLimit, IO_CONCURRENCY } from './concurrency';
import { formatFor } from './note-format';
import { assetsDirFor, isDocumentPath } from './paths';
import { fold, search, type IndexedNote, type SearchDocument, type SearchHit, type TagMode } from './search';
import type { Storage, StorageEntry } from './storage';
import { isHiddenName } from './tree';

/** Raise when the shape of Indexed or the way it is computed changes, so that old caches are dropped. */
const CACHE_VERSION = 2;
const CS_COLLATOR = new Intl.Collator('cs');
const PATH_COLLATOR = new Intl.Collator();

const isHiddenNotePath = (path: string): boolean =>
  path.split('/').some((part, i, all) => isHiddenName(part, i < all.length - 1 ? 'dir' : 'file'));

interface Indexed extends SearchDocument {
  stamp: string;
  status: string;
  links: { href: string; target: string }[];
  /** DocRoot paths of referenced images. */
  images: string[];
}

export class NoteIndex {
  private index = new Map<string, Indexed>();
  private files = new Set<string>();
  /** Reverse link index (target -> linking notes) and set of all referenced paths; built lazily and invalidated on updates. */
  private backlinksCache: Map<string, IndexedNote[]> | null = null;
  private usedRefsCache: Set<string> | null = null;

  private invalidateDerived(): void {
    this.backlinksCache = null;
    this.usedRefsCache = null;
  }

  /**
   * Re-reads only notes whose size or time changed. Returns true when the indexed content changed.
   * `progress` is called with (read, toRead) before the first and after every re-read note.
   */
  async update(storage: Storage, entries: StorageEntry[], progress?: (done: number, total: number) => void): Promise<boolean> {
    this.files = new Set(entries.map((e) => e.path));
    const next = new Map<string, Indexed>();
    const toRead: { path: string; stamp: string }[] = [];
    let changed = false;
    for (const e of entries) {
      if (e.kind !== 'file' || !isDocumentPath(e.path) || isHiddenNotePath(e.path)) continue;
      const stamp = `${e.modified}:${e.size}`;
      const known = this.index.get(e.path);
      if (known?.stamp === stamp) next.set(e.path, known);
      else toRead.push({ path: e.path, stamp });
    }
    progress?.(0, toRead.length);
    let done = 0;
    await forEachLimit(toRead, IO_CONCURRENCY, async ({ path, stamp }) => {
      try {
        next.set(path, this.parse(path, stamp, await storage.readText(path)));
        changed = true;
      } catch {
        // Unreadable (e.g. not UTF-8) or removed meanwhile: leave it out and retry next time.
      }
      progress?.(++done, toRead.length);
    });
    changed ||= [...this.index.keys()].some((path) => !next.has(path));
    this.index = next;
    if (changed) this.invalidateDerived();
    return changed;
  }

  /** Number of documents in `entries` whose stamp is missing or outdated in the index. */
  staleCount(entries: StorageEntry[]): number {
    let stale = 0;
    for (const e of entries) {
      if (e.kind !== 'file' || !isDocumentPath(e.path) || isHiddenNotePath(e.path)) continue;
      if (this.index.get(e.path)?.stamp !== `${e.modified}:${e.size}`) stale++;
    }
    return stale;
  }

  serialize(): string {
    return JSON.stringify({ version: CACHE_VERSION, notes: [...this.index.values()] });
  }

  /** Loads a cache written by serialize(); anything unexpected is ignored. The next update() verifies it. */
  restore(cache: string): void {
    try {
      const data = JSON.parse(cache) as { version: number; notes: Indexed[] };
      if (data.version !== CACHE_VERSION) return;
      const valid = data.notes.every((n) => typeof n.path === 'string' && typeof n.text === 'string' && Array.isArray(n.links)
        && Array.isArray(n.images) && Array.isArray(n.tags) && typeof n.status === 'string');
      if (valid) {
        this.index = new Map(data.notes.map((n) => [n.path, n]));
        this.invalidateDerived();
      }
    } catch {
      // A damaged cache is rebuilt from the notes.
    }
  }

  get notes(): IndexedNote[] {
    return [...this.index.values()].map(({ path, title }) => ({ path, title }));
  }

  /** `folder` limits the search to the notes below it; `limit` caps the hits (default 100); `tagMode` is 'or' (default) or 'and'. */
  search(query: string, tags: string[] = [], options: { folder?: string; limit?: number; tagMode?: TagMode } = {}): SearchHit[] {
    const prefix = options.folder ? `${options.folder.replace(/\/+$/, '')}/` : '';
    const documents = prefix ? [...this.index.values()].filter((n) => n.path.startsWith(prefix)) : this.index.values();
    return search(documents, query, tags, options.limit, options.tagMode);
  }

  /**
   * All tags with the number of notes using them; spellings differing in case or accents count together.
   * `prefix` keeps tags starting with it (case and accents ignored); `limit` keeps the most used ones. Alphabetical either way.
   */
  tags(options: { prefix?: string; limit?: number } = {}): { tag: string; count: number }[] {
    const all = new Map<string, { tag: string; count: number }>();
    for (const note of this.index.values()) {
      for (const tag of note.tags) {
        const key = fold(tag);
        const known = all.get(key);
        if (known) known.count++;
        else all.set(key, { tag, count: 1 });
      }
    }
    const start = fold(options.prefix ?? '');
    let result = [...all.entries()].filter(([key]) => key.startsWith(start)).map(([, value]) => value);
    if (options.limit !== undefined && options.limit < result.length) {
      result = result.sort((a, b) => b.count - a.count || CS_COLLATOR.compare(a.tag, b.tag)).slice(0, Math.max(0, options.limit));
    }
    return result.sort((a, b) => CS_COLLATOR.compare(a.tag, b.tag));
  }

  /** Status values used by any note, sorted. */
  statuses(): string[] {
    return [...new Set([...this.index.values()].map((n) => n.status).filter(Boolean))].sort(CS_COLLATOR.compare);
  }

  /** Tags of one note. */
  tagsOf(path: string): string[] {
    return this.index.get(path)?.tags ?? [];
  }

  /** DocRoot paths of the files `path` links to, without duplicates. */
  linksOf(path: string): string[] {
    return [...new Set((this.index.get(path)?.links ?? []).map((l) => l.target))];
  }

  /** Notes linking to `path`, sorted by path. */
  backlinks(path: string): IndexedNote[] {
    if (!this.backlinksCache) {
      const map = new Map<string, IndexedNote[]>();
      for (const note of this.index.values()) {
        const seen = new Set<string>();
        for (const link of note.links) {
          if (link.target === note.path || seen.has(link.target)) continue;
          seen.add(link.target);
          let list = map.get(link.target);
          if (!list) { list = []; map.set(link.target, list); }
          list.push({ path: note.path, title: note.title });
        }
      }
      for (const list of map.values()) list.sort((a, b) => PATH_COLLATOR.compare(a.path, b.path));
      this.backlinksCache = map;
    }
    return this.backlinksCache.get(path) ?? [];
  }

  /** Hrefs in `path` pointing to files that do not exist. */
  broken(path: string): string[] {
    const links = this.index.get(path)?.links ?? [];
    return [...new Set(links.filter((l) => !this.files.has(l.target)).map((l) => l.href))];
  }

  /** Files in the note's assets folder that no note references. */
  orphans(path: string): string[] {
    const dir = `${assetsDirFor(path)}/`;
    if (!this.usedRefsCache) {
      const used = new Set<string>();
      for (const note of this.index.values()) {
        for (const img of note.images) used.add(img);
        for (const link of note.links) used.add(link.target);
      }
      this.usedRefsCache = used;
    }
    const out: string[] = [];
    for (const f of this.files) {
      if (f.startsWith(dir) && !this.usedRefsCache.has(f)) out.push(f);
    }
    return out.sort();
  }

  private parse(path: string, stamp: string, content: string): Indexed {
    const format = formatFor(path);
    if (!format) throw new Error(`no note format for ${path}`);
    const info = format.read(path, content);
    return { path, stamp, title: info.title, tags: info.tags, status: info.properties.status.trim(), text: info.text, links: info.links, images: info.images };
  }
}
