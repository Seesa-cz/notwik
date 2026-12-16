// The DocRoot trash `.notwik-trash/` (D54, T149, T150): MCP and the web version move deleted entries to `<stamp>/<original path>` there.
// One stamp folder = one deletion (a note together with its assets folder). It is hidden from the tree, the index and the search;
// the settings list, restore and purge it.
import { forEachLimit, IO_CONCURRENCY } from './concurrency';
import { isoTimestamp } from './meta';
import { assetsDirFor, basename, childNames, dirname, isDocumentPath, uniqueName } from './paths';
import type { Storage, StorageEntry } from './storage';

export const TRASH_DIR = '.notwik-trash';
/** Written into the stamp folder: which path was deleted, when and by whom. Older deletions have none. */
const MANIFEST = '.notwik-deleted.json';

export interface TrashItem {
  /** The stamp folder below .notwik-trash. */
  id: string;
  /** Where the entry was before it was deleted. */
  path: string;
  kind: 'file' | 'dir';
  /** ISO time of the deletion. */
  deleted: string;
  /** Bytes and files inside, the assets folder of a note included. */
  size: number;
  files: number;
  /** Who deleted it ('mcp', a portal user), when known. */
  by?: string;
}

export const isTrashPath = (path: string) => path === TRASH_DIR || path.startsWith(`${TRASH_DIR}/`);

/** The DocRoot without its trash: what the tree, the index and the search work on. */
export const withoutTrash = (entries: StorageEntry[]) => entries.filter((e) => !isTrashPath(e.path));

/** Folder name of a deletion: local time to the millisecond, e.g. 20261211-153012-042. */
export function trashStamp(now: Date): string {
  return isoTimestamp(now).replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + `-${String(now.getMilliseconds()).padStart(3, '0')}`;
}

/** The time a stamp stands for (local time), for deletions without a manifest. */
function stampTime(stamp: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-(\d{3}))?/.exec(stamp);
  if (!m) return '';
  const [, y, mo, d, h, mi, s, ms] = m.map(Number);
  return isoTimestamp(new Date(y, mo - 1, d, h, mi, s, ms || 0));
}

/**
 * Moves `paths` (the deleted entry first, e.g. a note and then its assets folder) into one new stamp folder and records the deletion.
 * Returns where the first path went.
 */
export async function moveToTrash(storage: Storage, paths: string[], by?: string, now: Date = new Date()): Promise<string> {
  const taken = new Set((await storage.list()).filter((e) => e.kind === 'dir' && dirname(e.path) === TRASH_DIR).map((e) => basename(e.path)));
  let stamp = trashStamp(now);
  // Two deletions in the same millisecond (a quick multi-delete) must not share a folder.
  for (let i = 2; taken.has(stamp); i++) stamp = `${trashStamp(now)}-${i}`;
  const base = `${TRASH_DIR}/${stamp}`;
  for (const path of paths) await storage.rename(path, `${base}/${path}`);
  await storage.writeText(`${base}/${MANIFEST}`, JSON.stringify({ path: paths[0], deleted: isoTimestamp(now), ...(by ? { by } : {}) }, null, 2));
  return `${base}/${paths[0]}`;
}

/** Without a manifest: the deleted entry is found by walking down single folders to a note (with its assets) or a folder. */
function guessPath(inside: StorageEntry[]): string {
  let rel = '';
  for (;;) {
    const children = inside.filter((e) => dirname(e.path) === rel);
    if (children.length === 1 && children[0].kind === 'dir') {
      rel = children[0].path;
      continue;
    }
    const docs = children.filter((e) => e.kind === 'file' && isDocumentPath(e.path));
    if (docs.length === 1 && children.every((e) => e === docs[0] || e.path === assetsDirFor(docs[0].path))) return docs[0].path;
    return rel || (children[0]?.path ?? '');
  }
}

/** The deletions in the trash, newest first. `entries` is the full DocRoot listing (with the trash). */
export async function listTrash(storage: Storage, entries: StorageEntry[]): Promise<TrashItem[]> {
  const prefix = `${TRASH_DIR}/`;
  const byStamp = new Map<string, StorageEntry[]>();
  for (const e of entries) {
    if (!e.path.startsWith(prefix)) continue;
    const rest = e.path.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash < 0) {
      if (e.kind === 'dir' && !byStamp.has(rest)) byStamp.set(rest, []);
      continue;
    }
    const id = rest.slice(0, slash);
    let list = byStamp.get(id);
    if (!list) { list = []; byStamp.set(id, list); }
    list.push({ ...e, path: rest.slice(slash + 1) });
  }
  const stamps = [...byStamp.entries()];
  const items: TrashItem[] = [];
  await forEachLimit(stamps, IO_CONCURRENCY, async ([id, inside]) => {
    const content = inside.filter((e) => e.path !== MANIFEST);
    if (!content.length) return;
    let manifest: { path?: unknown; deleted?: unknown; by?: unknown; restored?: unknown } = {};
    if (inside.some((e) => e.path === MANIFEST)) {
      try { manifest = JSON.parse(await storage.readText(`${prefix}${id}/${MANIFEST}`)) as typeof manifest; } catch { /* guessed below */ }
    }
    if (manifest.restored) return;
    const path = typeof manifest.path === 'string' && content.some((e) => e.path === manifest.path) ? manifest.path : guessPath(content);
    const files = content.filter((e) => e.kind === 'file');
    items.push({
      id, path,
      kind: content.find((e) => e.path === path)?.kind ?? 'dir',
      deleted: typeof manifest.deleted === 'string' ? manifest.deleted : stampTime(id),
      size: files.reduce((sum, e) => sum + e.size, 0),
      files: files.length,
      ...(typeof manifest.by === 'string' ? { by: manifest.by } : {}),
    });
  });
  return items.sort((a, b) => b.id.localeCompare(a.id));
}

/**
 * Puts a deletion back where it was; a taken name gets a free one ("Note 2.html"). A note's assets folder follows its note.
 * Returns the path it got. `entries` is the full DocRoot listing.
 */
export async function restoreFromTrash(storage: Storage, entries: StorageEntry[], item: TrashItem): Promise<string> {
  const base = `${TRASH_DIR}/${item.id}`;
  const live = withoutTrash(entries);
  const parent = dirname(item.path);
  const target = (parent ? `${parent}/` : '') + uniqueName(basename(item.path), childNames(live, parent));
  if (parent) await storage.mkdir(parent);
  await storage.rename(`${base}/${item.path}`, target);
  const assets = `${base}/${assetsDirFor(item.path)}`;
  if (item.kind === 'file' && entries.some((e) => e.kind === 'dir' && e.path === assets)) {
    const assetsTarget = assetsDirFor(target);
    if (!live.some((e) => e.path.toLowerCase() === assetsTarget.toLowerCase())) await storage.rename(assets, assetsTarget);
  }
  // The stamp folder stays, marked as restored: listTrash skips it, emptying the trash takes it. Removing it here would put
  // an empty folder into the OS trash on the desktop, where the DocRoot's remove goes.
  await storage.writeText(`${base}/${MANIFEST}`, JSON.stringify({ path: item.path, deleted: item.deleted, restored: isoTimestamp(new Date()), restoredTo: target }, null, 2));
  return target;
}

/** Removes deletions from the trash for good (on the desktop the DocRoot's remove goes to the OS trash); none left = no trash folder. */
export async function purgeTrash(storage: Storage, ids: string[] | 'all'): Promise<void> {
  if (ids === 'all') return storage.remove(TRASH_DIR);
  for (const id of ids) await storage.remove(`${TRASH_DIR}/${id}`);
}
