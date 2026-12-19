// The notwik_* tools as plain functions over a Storage, so they can be tested without the MCP transport (D44).
import { ensureDom } from './dom';
import {
  addDecision, addTask, appendLog, assertPathLength, assetsDirFor, checkHtmlProfile, checkSlug, childNames, DEV_KINDS, devDir, devSkeleton, dirname,
  fileStemFromTitle, invalidNameReason, joinDocRootPath, markdownMeta, newNoteDocument, noteFileName, noteStem, parseDecisions, parseTasks, readFolderMeta,
  readProperties, readTags, readTitle, setDecisionStatus, setTaskState, type DevKind, type NewDecision, formatFor, isHiddenName, isTrashPath, moveToTrash, isNotePath,
  isoTimestamp, joinNote, LinkUpdateError, NoteIndex, normalizeDocRootPath, containingFolder, FOLDER_META_FILE, parseFolderMeta, semanticExcludedFolders,
  withoutTrash, writeFolderMeta, setMeta, setTags, setTitle, splitNote, uniqueName, updateLinksAfterMove, NullSemanticIndex, SemanticSync, SemanticUnavailableError, updateText, WriteConflictError,
  type ProfileIssue, type SemanticIndex, type Storage, type StorageEntry, type TagMode, type NoteParts,
} from '@notwik/core';

interface SemanticState { pending: number; syncing: boolean; error: string }

/** Optional persistence of the fulltext `NoteIndex` cache across server restarts. */
export interface IndexCache {
  load(): Promise<string | null>;
  save(data: string): Promise<void>;
}

/** Deleted notes belong to the user, who restores or erases them in the app; agents neither read nor change them (T204). */
function assertNotTrash(path: string): void {
  if (isTrashPath(path.toLowerCase())) throw new Error(`${path}: is in the trash`);
}

export class NotwikTools {
  private index = new NoteIndex();
  private indexCache?: IndexCache;
  private cacheLoad: Promise<void> | null = null;

  private semanticState: SemanticState = { pending: 0, syncing: false, error: '' };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private again = false;
  private unwatch: (() => void) | undefined;

  constructor(
    private storage: Storage,
    private semantic: SemanticIndex = new NullSemanticIndex(),
    private options: { debounceMs?: number; retryMs?: number; writeDir?: string; indexCache?: IndexCache } = {},
  ) {
    const dir = (options.writeDir ?? '').trim();
    this.writeDir = dir === '' || dir === '.' ? '' : normalizeDocRootPath(dir);
    this.indexCache = options.indexCache;
  }

  /** Attaches an index cache when none was given to the constructor (e.g. `createWebServer` wiring `indexFile`). */
  setIndexCache(cache: IndexCache): void {
    if (!this.indexCache) this.indexCache = cache;
  }

  /** Writes are limited to this category scope; '' = everything. Reading is never limited. */
  readonly writeDir: string;

  private assertWritable(path: string): void {
    const dir = this.writeDir.toLowerCase();
    const target = path.toLowerCase();
    if (dir && target !== dir && !target.startsWith(`${dir}/`)) throw new Error(`writes are limited to category "${this.writeDir}": ${path}`);
  }

  private async assertCategoryDescribed(category: string): Promise<void> {
    const meta = await readFolderMeta(this.storage, category);
    if (!meta.description) {
      throw new Error(`category "${category || '.'}" does not exist or has no description: define it first with notwik_set_category`);
    }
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
      const entries = await this.storage.list();
      await this.refresh(entries);
      if (await this.semantic.available()) {
        this.semanticState.syncing = true;
        // Folders with `semantic_search: false` in their .notwik.yaml (T143, T173) stay out of the semantic index.
        const excluded = await semanticExcludedFolders(this.storage, entries);
        await new SemanticSync(this.storage, this.semantic, excluded).syncAll(entries, (done, total) => {
          this.semanticState.pending = total - done;
        });
        this.semanticState = { pending: 0, syncing: false, error: '' };
      } else if (!(this.semantic instanceof NullSemanticIndex)) {
        // Right after a start the service is often still loading its model (T195).
        throw new SemanticUnavailableError('the semantic service does not answer or is still loading');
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

  private ensureCacheLoaded(): Promise<void> {
    if (!this.indexCache) return Promise.resolve();
    if (!this.cacheLoad) {
      const cache = this.indexCache;
      this.cacheLoad = cache.load()
        .then((data) => { if (data && this.index.notes.length === 0) this.index.restore(data); })
        .catch(() => {});
    }
    return this.cacheLoad;
  }

  /** Brings the index up to date; only notes whose size or time changed are read again. */
  private async refresh(rawEntries?: StorageEntry[]): Promise<void> {
    await this.ensureCacheLoaded();
    const entries = withoutTrash(rawEntries ?? await this.storage.list()).filter((e) => !e.path.split('/').some((p) => p.startsWith('.')));
    if (await this.index.update(this.storage, entries)) {
      await this.indexCache?.save(this.index.serialize()).catch(() => {});
    }
  }

  /** Brings the note index up to date and returns its serialized cache snapshot. */
  async serializedIndex(): Promise<string> {
    await this.refresh();
    return this.index.serialize();
  }

  /** Notes with title and tags, optionally below a category. */
  async list(category = ''): Promise<{ path: string; title: string; tags: string[] }[]> {
    await this.refresh();
    const prefix = category ? `${normalizeDocRootPath(category)}/` : '';
    return this.index.notes
      .filter((n) => n.path.startsWith(prefix))
      .map((n) => ({ path: n.path, title: n.title, tags: this.index.tagsOf(n.path) }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  /**
   * Categories at and below `category` ('' = root) with their description and the number of notes directly in them; hidden directories are
   * left out. `semanticExcluded` is set on categories left out of the semantic search (`semantic_search: false` on the category or an ancestor).
   */
  async categories(category = ''): Promise<{ category: string; description: string; notes: number; semanticExcluded?: true }[]> {
    const base = category === '.' ? '' : category ? normalizeDocRootPath(category) : '';
    const entries = await this.storage.list();
    const hidden = (path: string) => path.split('/').some((part) => isHiddenName(part, 'dir'));
    const below = (path: string) => !base || path === base || path.startsWith(`${base}/`);
    const dirs = entries.filter((e) => e.kind === 'dir' && below(e.path) && !hidden(e.path)).map((e) => e.path);
    if (base && !dirs.includes(base)) throw new Error(`no such category: ${category}`);
    if (!base) dirs.push('');
    await this.refresh(entries);
    const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
    const counts = new Map<string, number>();
    for (const n of this.index.notes) counts.set(parentOf(n.path), (counts.get(parentOf(n.path)) ?? 0) + 1);
    const metaFiles = entries.filter((e) => e.kind === 'file' && (e.path === FOLDER_META_FILE || e.path.endsWith(`/${FOLDER_META_FILE}`)));
    const parsedMeta = new Map<string, ReturnType<typeof parseFolderMeta>>();
    const excluded: string[] = [];
    for (const file of metaFiles) {
      let text: string;
      try {
        text = await this.storage.readText(file.path);
      } catch {
        continue;
      }
      const meta = parseFolderMeta(text);
      parsedMeta.set(file.path, meta);
      const dir = file.path.slice(0, Math.max(0, file.path.length - FOLDER_META_FILE.length - 1));
      if (dir && !meta.semanticSearch) excluded.push(dir);
    }
    const result = [];
    for (const path of dirs.sort((a, b) => a.localeCompare(b))) {
      const file = path ? `${path}/${FOLDER_META_FILE}` : FOLDER_META_FILE;
      const description = parsedMeta.get(file)?.description ?? '';
      result.push({ category: path, description, notes: counts.get(path) ?? 0, ...(path && containingFolder(path, excluded) ? { semanticExcluded: true as const } : {}) });
    }
    return result;
  }

  /** Creates or updates a category description inside the write scope (other settings in `.notwik.yaml` stay); a blank description is refused. */
  async setCategory(category: string, description: string): Promise<{ category: string; description: string }> {
    const clean = category === '.' || category === '' ? '' : normalizeDocRootPath(category);
    this.assertWritable(clean);
    for (const part of clean ? clean.split('/') : []) {
      const reason = invalidNameReason(part);
      if (reason) throw new Error(`invalid category name "${part}": ${reason}`);
      if (isHiddenName(part, 'dir')) throw new Error(`hidden category: ${category}`);
    }
    const trimmed = description.trim();
    if (!trimmed) throw new Error('category description must not be empty');
    if (clean) {
      assertPathLength(this.storage.root, `${clean}/${FOLDER_META_FILE}`);
      const entries = await this.storage.list();
      if (entries.some((e) => e.kind === 'file' && (e.path === clean || clean.startsWith(`${e.path}/`)))) {
        throw new Error(`not a category: ${category}`);
      }
      await this.storage.mkdir(clean);
    }
    await writeFolderMeta(this.storage, clean, { description: trimmed });
    return { category: clean, description: trimmed };
  }

  /**
   * Body of a note (inner `<body>` HTML for `.html` documents, Markdown body without frontmatter for `.md` notes) plus metadata.
   * `offset` (1-based line, negative = from the end) and `limit` (lines) read a slice of a long body; `total_lines` gives the body length.
   */
  async read(path: string, offset?: number, limit?: number): Promise<{ path: string; content: string; title: string; tags: string[]; properties: Record<string, string>; total_lines: number; from_line: number; to_line: number }> {
    const clean = normalizeDocRootPath(path);
    assertNotTrash(clean);
    const format = formatFor(clean);
    if (!format) throw new Error(`not a note: ${path}`);
    const whole = await this.storage.readText(clean);
    let title: string;
    let tags: string[];
    let properties: Record<string, string>;
    let rawBody: string;
    if (format.id === 'markdown') {
      const md = markdownMeta(clean, whole);
      title = md.title;
      tags = md.tags;
      properties = md.properties;
      rawBody = md.body;
    } else {
      const parts = splitNote(whole);
      title = readTitle(parts.prefix) || noteStem(clean);
      tags = readTags(parts.prefix);
      properties = readProperties(parts.prefix);
      rawBody = parts.body;
    }
    const body = rawBody.replace(/^\r?\n/, '');
    const lines = body.split('\n');
    const total = body === '' ? 0 : body.endsWith('\n') ? lines.length - 1 : lines.length;
    const start = offset === undefined || offset === 0 ? 0 : offset < 0 ? Math.max(0, total + offset) : Math.min(total, offset - 1);
    const end = limit === undefined ? total : Math.min(total, start + Math.max(0, limit));
    const part = offset === undefined && limit === undefined ? body : lines.slice(start, end).map((l) => `${l}\n`).join('');
    return { path: clean, content: part, title, tags, properties, total_lines: total, from_line: end > start ? start + 1 : 0, to_line: end };
  }

  /**
   * `fulltext` (default) works always. `semantic` (meaning) and `hybrid` (meaning + words) need the notwik-semantic service and fail with a clear
   * error when it is off or unreachable; the service is kept up to date in the background (start), so a search answers at once, from what it already has.
   * An empty query with `tags` or `category` lists the matching notes (fulltext only). `tagMode` is 'or' (default) or 'and'. `k` caps the hits (default 20, at most 100).
   */
  async search(query = '', tags: string[] = [], mode: 'fulltext' | 'semantic' | 'hybrid' = 'fulltext', category?: string, k = 20, tagMode: TagMode = 'or'): Promise<{ path: string; title: string; tags: string[]; snippet: string; score?: number }[]> {
    const limit = Math.min(100, Math.max(1, Math.floor(k)));
    const folder = category ? normalizeDocRootPath(category) : undefined;
    if (mode === 'fulltext') {
      await this.refresh();
      return this.index.search(query, tags, { folder, limit, tagMode }).map(({ path, title, tags: t, snippet }) => ({ path, title, tags: t, snippet }));
    }
    if (!query.trim()) throw new Error(`mode ${mode} needs a query (use fulltext to list notes by tags or category)`);
    const hits = await this.semantic.search(query, {
      mode: mode === 'semantic' ? 'dense' : 'hybrid',
      tags: tags.length ? tags : undefined,
      ...(tags.length && tagMode !== 'or' ? { tag_mode: tagMode } : {}),
      folder,
      k: limit,
    });
    return hits.map((h) => ({ path: h.path, title: h.title, tags: h.tags, snippet: h.heading ? `${h.heading}: ${h.snippet}` : h.snippet, score: h.score }));
  }

  /** All tags with the number of notes using them; optional prefix filter and cap on the most used. */
  async tags(prefix?: string, limit?: number): Promise<{ tag: string; count: number }[]> {
    await this.refresh();
    return this.index.tags({ prefix, limit });
  }

  /** Drops the fulltext index and builds it again from the files; the semantic service is brought up to date right after, in the background. */
  async reindex(): Promise<{ notes: number }> {
    this.index = new NoteIndex();
    this.cacheLoad = Promise.resolve();
    const entries = withoutTrash(await this.storage.list()).filter((e) => !e.path.split('/').some((p) => p.startsWith('.')));
    await this.index.update(this.storage, entries);
    await this.indexCache?.save(this.index.serialize()).catch(() => {});
    this.syncLater(0);
    return { notes: this.index.notes.length };
  }

  /** Outgoing note links, notes linking here, and links that point nowhere. */
  async links(path: string): Promise<{ path: string; links: string[]; backlinks: { path: string; title: string }[]; broken: string[] }> {
    const clean = normalizeDocRootPath(path);
    await this.refresh();
    return { path: clean, links: this.index.linksOf(clean), backlinks: this.index.backlinks(clean), broken: this.index.broken(clean) };
  }

  /** Creates a note in an existing described category (a taken title gets a number). `body` is checked against the HTML profile; issues come back with the path. */
  async create(category: string, title: string, body?: string, tags: string[] = [], author = '', status = ''): Promise<{ path: string; issues: ProfileIssue[] }> {
    const folder = category ? normalizeDocRootPath(category) : '';
    this.assertWritable(folder);
    await this.assertCategoryDescribed(folder);
    const cleanTitle = title.trim();
    if (body !== undefined) await ensureDom();
    const checked = body === undefined ? null : checkHtmlProfile(body);
    const doc = newNoteDocument(cleanTitle || fileStemFromTitle(cleanTitle), tags, 'cs', { author, status, created: isoTimestamp(new Date()) });
    const content = checked ? joinNote({ ...splitNote(doc), body: `\n${checked.html}\n` }) : doc;
    const taken = childNames(await this.storage.list(), folder);
    for (;;) {
      const name = uniqueName(noteFileName(cleanTitle.replace(/^\.+/, '')), taken);
      const path = joinDocRootPath(folder, name);
      assertPathLength(this.storage.root, path);
      try {
        await this.storage.writeText(path, content, '');
        return { path, issues: checked?.issues ?? [] };
      } catch (e) {
        if (!(e instanceof WriteConflictError)) throw e;
        taken.push(name); // Taken meanwhile: try the next free one.
      }
    }
  }

  /** Replaces the body of a note; the head (title, tags, properties) stays, `modified` is updated. */
  async write(path: string, body: string): Promise<{ path: string; issues: ProfileIssue[] }> {
    const clean = this.writablePath(path);
    await ensureDom();
    const checked = checkHtmlProfile(body);
    await this.updateNote(clean, (parts) => { parts.body = `\n${checked.html}\n`; });
    return { path: clean, issues: checked.issues };
  }

  /** Changes title, tags, status or author; omitted values stay, an empty string clears status or author. */
  async setProperties(path: string, changes: { title?: string; tags?: string[]; status?: string; author?: string }): Promise<{ path: string }> {
    const clean = this.writablePath(path);
    await this.updateNote(clean, (parts) => {
      if (changes.title !== undefined) parts.prefix = setTitle(parts.prefix, changes.title);
      if (changes.tags !== undefined) parts.prefix = setTags(parts.prefix, changes.tags);
      if (changes.status !== undefined) parts.prefix = setMeta(parts.prefix, 'status', changes.status);
      if (changes.author !== undefined) parts.prefix = setMeta(parts.prefix, 'author', changes.author);
    });
    return { path: clean };
  }

  /**
   * Replaces `oldText` by `newText` in the body of a note (the HTML `notwik_read` shows). `oldText` must occur exactly once unless `replaceAll`;
   * the result is checked against the HTML profile like a write.
   */
  async patch(path: string, oldText: string, newText: string, replaceAll = false): Promise<{ path: string; replaced: number; issues: ProfileIssue[] }> {
    const clean = this.writablePath(path);
    if (oldText === '') throw new Error('old must not be empty');
    await ensureDom();
    let replaced = 0;
    let issues: ProfileIssue[] = [];
    await this.updateNote(clean, (parts) => {
      const found = parts.body.split(oldText).length - 1;
      if (found === 0) throw new Error(`the text was not found in the body of ${clean}`);
      if (found > 1 && !replaceAll) throw new Error(`the text occurs ${found} times in ${clean}: add surrounding text to make it unique, or set replace_all`);
      const checked = checkHtmlProfile(parts.body.split(oldText).join(newText));
      parts.body = `\n${checked.html.replace(/^\n+|\n+$/g, '')}\n`;
      replaced = found;
      issues = checked.issues;
    });
    return { path: clean, replaced, issues };
  }

  /**
   * Moves a note (and its assets) to `newPath` (a new category and/or name) and rewrites links in other notes (and relative links of the moved note).
   * Both places must lie in the write scope and the target category must have a description. A taken target is refused.
   */
  async move(path: string, newPath: string): Promise<{ path: string; updated_links: string[]; links_not_updated?: string[] }> {
    const from = await this.writableNote(path);
    const to = normalizeDocRootPath(newPath);
    this.assertWritable(to);
    if (!isNotePath(to)) throw new Error(`the new path must be a note (.html): ${newPath}`);
    if (to === from) return { path: from, updated_links: [] };
    await this.assertCategoryDescribed(dirname(to));
    const entries = await this.storage.list();
    const taken = (p: string) => entries.some((e) => e.path.toLowerCase() === p.toLowerCase() && p.toLowerCase() !== from.toLowerCase());
    if (taken(to)) throw new Error(`already exists: ${to}`);
    const assets = entries.some((e) => e.kind === 'dir' && e.path === assetsDirFor(from)) ? assetsDirFor(from) : null;
    if (assets && taken(assetsDirFor(to))) throw new Error(`already exists: ${assetsDirFor(to)}`);
    assertPathLength(this.storage.root, to);
    await this.storage.rename(from, to);
    if (assets) await this.storage.rename(assets, assetsDirFor(to));
    this.syncLater(0);
    try {
      return { path: to, updated_links: await updateLinksAfterMove(this.storage, from, to) };
    } catch (e) {
      if (e instanceof LinkUpdateError) return { path: to, updated_links: [], links_not_updated: e.paths };
      throw e;
    }
  }

  /**
   * Never a hard delete (D54): the note and its assets folder move to `.notwik-trash/<time>/<path>` in the DocRoot, which is hidden and not indexed.
   * The reply lists the notes whose links to it are now broken.
   */
  async delete(path: string): Promise<{ path: string; trashed_to: string; broken_links_in: string[] }> {
    const clean = await this.writableNote(path);
    await this.refresh();
    const linking = this.index.backlinks(clean).map((n) => n.path);
    const entries = await this.storage.list();
    const assets = assetsDirFor(clean);
    const trashed_to = await moveToTrash(this.storage, entries.some((e) => e.kind === 'dir' && e.path === assets) ? [clean, assets] : [clean], 'mcp');
    this.syncLater(0);
    return { path: clean, trashed_to, broken_links_in: linking };
  }

  // ── Project dev history (D55): projects/<slug>/dev/{STATUS,TASK,PROGRESS,DECISIONS}.html ──

  private devQueue: Promise<unknown> = Promise.resolve();
  private scaffolded = new Set<string>();

  /** The dev notes of a project live below the write folder, like Mimir's write_dir (D56). */
  private devPath(project: string): string {
    return this.writeDir ? `${this.writeDir}/${devDir(project)}` : devDir(project);
  }

  /** Creates the four notes of a project and ensures category descriptions exist on `projects`, `projects/<slug>` and `projects/<slug>/dev`. */
  private async devScaffold(project: string): Promise<void> {
    const dir = this.devPath(project);
    const projectsCat = this.writeDir ? `${this.writeDir}/projects` : 'projects';
    const projectCat = `${projectsCat}/${project}`;
    const now = new Date();
    const today = isoTimestamp(now).slice(0, 10);
    const titles: Record<DevKind, string> = { STATUS: 'Status', TASK: 'Tasks', PROGRESS: 'Progress', DECISIONS: 'Decisions' };
    const existing = new Set((await this.storage.list()).map((e) => e.path));
    const defaultCategories: [string, string][] = [
      [projectsCat, 'Software and technical projects: per-project architecture, operational notes and development history.'],
      [projectCat, `Project ${project}: architecture, specifications and operational notes.`],
      [dir, `Project ${project}: dev history (STATUS, TASK, PROGRESS, DECISIONS) — manage TASK/PROGRESS/DECISIONS via notwik_dev_task / notwik_dev_log / notwik_dev_decision, STATUS via notwik_write.`],
    ];
    for (const [cat, description] of defaultCategories) {
      const metaFile = `${cat}/${FOLDER_META_FILE}`;
      const hasDesc = existing.has(metaFile) && Boolean(parseFolderMeta(await this.storage.readText(metaFile).catch(() => '')).description);
      if (!hasDesc) await writeFolderMeta(this.storage, cat, { description });
    }
    for (const kind of DEV_KINDS) {
      const path = `${dir}/${kind}.html`;
      if (existing.has(path)) continue;
      const parts = splitNote(newNoteDocument(`${titles[kind]} — ${project}`, ['dev-history', project], 'cs', { author: 'notwik', created: isoTimestamp(now) }));
      parts.body = `\n${devSkeleton(kind, project, today)}`;
      await this.storage.writeText(path, joinNote(parts));
    }
    this.scaffolded.add(dir);
  }

  /** Applies `change(body)` to one dev note, one at a time; `result` goes back to the caller. Without a `body` in the answer nothing is written. */
  private devUpdate<T>(project: string, kind: DevKind, change: (body: string) => { body?: string; result: T }): Promise<{ path: string; result: T }> {
    const run = async () => {
      checkSlug(project);
      const dir = this.devPath(project);
      const path = `${dir}/${kind}.html`;
      this.assertWritable(path);
      await ensureDom();
      const present = this.scaffolded.has(dir) && (await this.storage.readText(path).then(() => true, () => false));
      if (!present) await this.devScaffold(project);
      let result!: T;
      const written = await updateText(this.storage, path, (content) => {
        const parts = splitNote(content);
        const changed = change(parts.body);
        result = changed.result;
        if (changed.body === undefined) return content;
        parts.body = `\n${changed.body}`;
        parts.prefix = setMeta(parts.prefix, 'modified', isoTimestamp(new Date()));
        return joinNote(parts);
      });
      if (written) this.syncLater(0);
      return { path, result };
    };
    const next = this.devQueue.then(run, run);
    this.devQueue = next.catch(() => undefined);
    return next;
  }

  /** Without `id` adds a task (from `description` and acceptance criteria `ac`); with `id` sets its state (see setTaskState). */
  async devTask(project: string, o: { id?: string; description?: string; ac?: string[]; state?: string; reason?: string; decision?: string }): Promise<{ path: string; id: string; state?: string }> {
    if (o.id === undefined) {
      if (o.state !== undefined) throw new Error("a new task always starts as '[ ]': add it first, then set the state with id");
      const { path, result } = await this.devUpdate(project, 'TASK', (body) => {
        const added = addTask(body, o.description ?? '', o.ac);
        return { body: added.body, result: added.id };
      });
      return { path, id: result };
    }
    const id = o.id;
    if (o.state === undefined) throw new Error('state is required when id is given');
    const state = o.state;
    const { path } = await this.devUpdate(project, 'TASK', (body) => ({ body: setTaskState(body, id, state, o.reason, o.decision), result: null }));
    return { path, id, state };
  }

  /** Appends a row to PROGRESS under today's date; the tasks must exist in TASK. */
  async devLog(project: string, tasks: string[], summary: string, implementation: string): Promise<{ path: string; tasks: string[] }> {
    checkSlug(project);
    this.assertWritable(`${this.devPath(project)}/PROGRESS.html`);
    const { result: known } = await this.devUpdate(project, 'TASK', (body) => ({ result: parseTasks(body) }));
    const missing = tasks.filter((t) => !known.has(t));
    if (missing.length) throw new Error(`unknown task(s) ${missing.join(', ')}: add them with notwik_dev_task first`);
    const today = isoTimestamp(new Date()).slice(0, 10);
    const { path } = await this.devUpdate(project, 'PROGRESS', (body) => ({ body: appendLog(body, today, tasks, summary, implementation), result: null }));
    return { path, tasks };
  }

  /** Without `id` records a decision (title, context and decision are required); with `id` only its status changes. */
  async devDecision(project: string, o: Partial<NewDecision> & { id?: string }): Promise<{ path: string; id: string; status?: string }> {
    if (o.id !== undefined) {
      const id = o.id;
      const status = o.status ?? 'accepted';
      const { path } = await this.devUpdate(project, 'DECISIONS', (body) => ({ body: setDecisionStatus(body, id, status), result: null }));
      return { path, id, status };
    }
    const today = isoTimestamp(new Date()).slice(0, 10);
    const { path, result } = await this.devUpdate(project, 'DECISIONS', (body) => {
      const added = addDecision(body, today, { title: o.title ?? '', context: o.context ?? '', decision: o.decision ?? '', rejected: o.rejected, consequences: o.consequences, tasks: o.tasks, status: o.status });
      return { body: added.body, result: added.id };
    });
    return { path, id: result };
  }

  /** Changes a note and its `modified` date; runs again when somebody else wrote the note meanwhile (T196). */
  private async updateNote(path: string, change: (parts: NoteParts) => void): Promise<void> {
    await updateText(this.storage, path, (content) => {
      const parts = splitNote(content);
      change(parts);
      parts.prefix = setMeta(parts.prefix, 'modified', isoTimestamp(new Date()));
      return joinNote(parts);
    });
  }

  private writablePath(path: string): string {
    const clean = normalizeDocRootPath(path);
    this.assertWritable(clean);
    assertNotTrash(clean);
    const format = formatFor(clean);
    if (!format) throw new Error(`not a note: ${path}`);
    if (format.readOnly) throw new Error(`Markdown notes are read only: ${path}`);
    return clean;
  }

  /** Like `writablePath`, for a note that must exist. */
  private async writableNote(path: string): Promise<string> {
    const clean = this.writablePath(path);
    await this.storage.readText(clean);
    return clean;
  }
}
