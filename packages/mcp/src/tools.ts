import './dom';
// The notwik_* tools as plain functions over a Storage, so they can be tested without the MCP transport (D44).
import {
  checkHtmlProfile, createNote, formatFor, isHiddenName, isoTimestamp, joinNote, NoteIndex, normalizeDocRootPath, setMeta, setTags, setTitle, splitNote,
  NullSemanticIndex, SemanticSync, type ProfileIssue, type SemanticIndex, type Storage,
} from '@notwik/core';

interface SemanticState { pending: number; syncing: boolean; error: string }

export class NotwikTools {
  private index = new NoteIndex();

  private semanticState: SemanticState = { pending: 0, syncing: false, error: '' };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private again = false;
  private unwatch: (() => void) | undefined;

  constructor(
    private storage: Storage,
    private semantic: SemanticIndex = new NullSemanticIndex(),
    private options: { debounceMs?: number; retryMs?: number; writeDir?: string } = {},
  ) {
    const dir = (options.writeDir ?? '').trim();
    this.writeDir = dir === '' || dir === '.' ? '' : normalizeDocRootPath(dir);
  }

  /** Writes (create, write, set_properties) are limited to this DocRoot folder; '' = the whole DocRoot. Reading is never limited. */
  readonly writeDir: string;

  private assertWritable(path: string): void {
    const dir = this.writeDir.toLowerCase();
    const target = path.toLowerCase();
    if (dir && target !== dir && !target.startsWith(`${dir}/`)) throw new Error(`writes are limited to the folder "${this.writeDir}": ${path}`);
  }

  /**
   * Keeps the indexes current in the background (D49): one sync now, then after every change of the DocRoot (debounced) and again
   * while the semantic service is unreachable. Searches never wait for it.
   */
  async start(): Promise<void> {
    this.unwatch = await this.storage.watch(() => this.syncLater());
    this.syncLater(0);
  }

  stop(): void {
    this.unwatch?.();
    clearTimeout(this.timer);
  }

  private syncLater(ms = this.options.debounceMs ?? 2000): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), ms);
  }

  /** One pass at a time; a change during a pass triggers another one right after it. */
  async sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      await this.refresh();
      if (await this.semantic.available()) {
        this.semanticState.syncing = true;
        await new SemanticSync(this.storage, this.semantic).syncAll(await this.storage.list(), (done, total) => {
          this.semanticState.pending = total - done;
        });
        this.semanticState = { pending: 0, syncing: false, error: '' };
      }
    } catch (e) {
      this.semanticState = { ...this.semanticState, syncing: false, error: e instanceof Error ? e.message : String(e) };
      this.syncLater(this.options.retryMs ?? 30000);
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        this.syncLater(0);
      }
    }
  }

  /** Index state for the agent: how many notes the semantic service still has to take over. */
  status(): { notes: number; semantic: SemanticState & { enabled: boolean } } {
    return { notes: this.index.notes.length, semantic: { enabled: !(this.semantic instanceof NullSemanticIndex), ...this.semanticState } };
  }

  /** A short sentence when the semantic results may miss notes that are still being indexed, else null. */
  indexingNote(): string | null {
    const { pending, syncing, error } = this.semanticState;
    if (error) return `the semantic index could not be brought up to date (${error}); results may be incomplete, retrying`;
    return syncing || pending ? `the semantic index is catching up (${pending} notes pending); results may be incomplete` : null;
  }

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

  /**
   * `fulltext` (default) works always. `semantic` (meaning) and `hybrid` (meaning + words) need the notwik-semantic service and fail with a clear
   * error when it is off or unreachable; the service is kept up to date in the background (start), so a search answers at once, from what it already has.
   */
  async search(query: string, tags: string[] = [], mode: 'fulltext' | 'semantic' | 'hybrid' = 'fulltext'): Promise<{ path: string; title: string; tags: string[]; snippet: string; score?: number }[]> {
    if (mode === 'fulltext') {
      await this.refresh();
      return this.index.search(query, tags).map(({ path, title, tags: t, snippet }) => ({ path, title, tags: t, snippet }));
    }
    const hits = await this.semantic.search(query, { mode: mode === 'semantic' ? 'dense' : 'hybrid', tags: tags.length ? tags : undefined, k: 20 });
    return hits.map((h) => ({ path: h.path, title: h.title, tags: h.tags, snippet: h.heading ? `${h.heading}: ${h.snippet}` : h.snippet, score: h.score }));
  }

  /** Outgoing note links, notes linking here, and links that point nowhere. */
  async links(path: string): Promise<{ path: string; links: string[]; backlinks: { path: string; title: string }[]; broken: string[] }> {
    const clean = normalizeDocRootPath(path);
    await this.refresh();
    return { path: clean, links: this.index.linksOf(clean), backlinks: this.index.backlinks(clean), broken: this.index.broken(clean) };
  }

  /** Creates a note (a taken file name gets a number). `body` is checked against the HTML profile; the issues come back with the path. */
  async create(dir: string, title: string, body?: string, tags: string[] = [], author = ''): Promise<{ path: string; issues: ProfileIssue[] }> {
    const folder = dir ? normalizeDocRootPath(dir) : '';
    this.assertWritable(folder);
    const path = await createNote(this.storage, folder, title, author);
    const parts = splitNote(await this.storage.readText(path));
    const checked = body === undefined ? null : checkHtmlProfile(body);
    if (checked) parts.body = `\n${checked.html}\n`;
    if (tags.length) parts.prefix = setTags(parts.prefix, tags);
    await this.storage.writeText(path, joinNote(parts));
    return { path, issues: checked?.issues ?? [] };
  }

  /** Replaces the body of a note; the head (title, tags, properties) stays, `modified` is updated. */
  async write(path: string, body: string): Promise<{ path: string; issues: ProfileIssue[] }> {
    const clean = this.writableNote(path);
    const parts = splitNote(await this.storage.readText(await clean));
    const checked = checkHtmlProfile(body);
    parts.body = `\n${checked.html}\n`;
    parts.prefix = setMeta(parts.prefix, 'modified', isoTimestamp(new Date()));
    await this.storage.writeText(await clean, joinNote(parts));
    return { path: await clean, issues: checked.issues };
  }

  /** Changes title, tags, status or author; omitted values stay, an empty string clears status or author. */
  async setProperties(path: string, changes: { title?: string; tags?: string[]; status?: string; author?: string }): Promise<{ path: string }> {
    const clean = await this.writableNote(path);
    const parts = splitNote(await this.storage.readText(clean));
    if (changes.title !== undefined) parts.prefix = setTitle(parts.prefix, changes.title);
    if (changes.tags !== undefined) parts.prefix = setTags(parts.prefix, changes.tags);
    if (changes.status !== undefined) parts.prefix = setMeta(parts.prefix, 'status', changes.status);
    if (changes.author !== undefined) parts.prefix = setMeta(parts.prefix, 'author', changes.author);
    parts.prefix = setMeta(parts.prefix, 'modified', isoTimestamp(new Date()));
    await this.storage.writeText(clean, joinNote(parts));
    return { path: clean };
  }

  private async writableNote(path: string): Promise<string> {
    this.assertWritable(normalizeDocRootPath(path));
    return this.existingNote(path);
  }

  private async existingNote(path: string): Promise<string> {
    const clean = normalizeDocRootPath(path);
    if (!formatFor(clean)) throw new Error(`not a note: ${path}`);
    await this.storage.readText(clean);
    return clean;
  }
}
