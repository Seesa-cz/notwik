import './dom';
// The notwik_* tools as plain functions over a Storage, so they can be tested without the MCP transport (D44).
import { formatFor, isHiddenName, NoteIndex, normalizeDocRootPath, type Storage } from '@notwik/core';

export class NotwikTools {
  private index = new NoteIndex();

  constructor(private storage: Storage) {}

  /** Brings the index up to date; only notes whose size or time changed are read again. */
  private async refresh(): Promise<void> {
    const entries = (await this.storage.list()).filter((e) => !e.path.split('/').some((part, i, all) => isHiddenName(part, i < all.length - 1 ? 'dir' : e.kind)));
    await this.index.update(this.storage, entries);
  }

  /** Notes with title and tags, optionally below a folder. */
  async list(dir = ''): Promise<{ path: string; title: string; tags: string[] }[]> {
    await this.refresh();
    const prefix = dir ? `${normalizeDocRootPath(dir)}/` : '';
    return this.index.notes
      .filter((n) => n.path.startsWith(prefix))
      .map((n) => ({ path: n.path, title: n.title, tags: this.index.tagsOf(n.path) }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  /** The whole note file and what a format reads from it. */
  async read(path: string): Promise<{ path: string; content: string; title: string; tags: string[]; properties: Record<string, string> }> {
    const clean = normalizeDocRootPath(path);
    const format = formatFor(clean);
    if (!format) throw new Error(`not a note: ${path}`);
    const content = await this.storage.readText(clean);
    const info = format.read(clean, content);
    return { path: clean, content, title: info.title, tags: info.tags, properties: info.properties };
  }

  async search(query: string, tags: string[] = []): Promise<{ path: string; title: string; tags: string[]; snippet: string }[]> {
    await this.refresh();
    return this.index.search(query, tags).map(({ path, title, tags: t, snippet }) => ({ path, title, tags: t, snippet }));
  }

  /** Outgoing note links, notes linking here, and links that point nowhere. */
  async links(path: string): Promise<{ path: string; links: string[]; backlinks: { path: string; title: string }[]; broken: string[] }> {
    const clean = normalizeDocRootPath(path);
    await this.refresh();
    return { path: clean, links: this.index.linksOf(clean), backlinks: this.index.backlinks(clean), broken: this.index.broken(clean) };
  }
}
