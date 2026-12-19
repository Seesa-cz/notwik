// User operations on notes and folders: create, rename, move; validation and collision checks.
import { rewriteLinks, type Moves } from './links';
import { isoTimestamp, readTitle, setMeta, setTitle } from './meta';
import { htmlFormat } from './note-format';
import { joinNote, splitNote } from './note';
import {
  NOTE_EXT, assetsDirFor, basename, childNames, dirname, fileStemFromTitle, invalidNameReason, isNotePath, joinDocRootPath, noteFileName,
  pathTooLong, remapPath, uniqueName,
} from './paths';
import { updateText, type Storage, type StorageEntry } from './storage';
import { isHiddenName } from './tree';

export type DocRootOpCode = 'invalid-name' | 'hidden-name' | 'exists' | 'into-itself' | 'too-long';

export class DocRootOpError extends Error {
  constructor(readonly code: DocRootOpCode, readonly detail: string) {
    super(`${code}: ${detail}`);
  }
}

function assertName(name: string, kind: 'file' | 'dir'): void {
  const reason = invalidNameReason(name);
  if (reason) throw new DocRootOpError('invalid-name', reason);
  if (isHiddenName(name, kind)) throw new DocRootOpError('hidden-name', name);
}

/** Refuses paths longer than OneDrive allows, counted from the DocRoot location on disk (`root`). */
export function assertPathLength(root: string | undefined, ...paths: string[]): void {
  const long = paths.find((p) => pathTooLong(p, root));
  if (long !== undefined) throw new DocRootOpError('too-long', long);
}

/** A rename or move of `path` to `target` must keep every path inside it (and its own assets) short enough. */
function assertMoveLength(entries: StorageEntry[], root: string | undefined, path: string, target: string): void {
  const moved = [target];
  for (const e of entries) {
    if (e.path.startsWith(`${path}/`)) moved.push(remapPath(e.path, path, target));
  }
  const assets = isNotePath(path) ? ownAssets(entries, path, null) : null;
  if (assets) {
    for (const e of entries) {
      if (e.path === assets || e.path.startsWith(`${assets}/`)) moved.push(remapPath(e.path, assets, assetsDirFor(target)));
    }
  }
  assertPathLength(root, ...moved);
}

/** Case-insensitive like Windows and OneDrive; `self` is ignored so that case-only renames pass. */
function assertFree(entries: StorageEntry[], target: string, self: string): void {
  const wanted = target.toLowerCase();
  if (entries.some((e) => e.path !== self && e.path.toLowerCase() === wanted)) throw new DocRootOpError('exists', target);
}

/**
 * Assets folder that belongs to the note alone (a 'x.htm' next to 'x.html' would share it), or null.
 * Checks that it can follow the note to `target`.
 */
function ownAssets(entries: StorageEntry[], path: string, target: string | null): string | null {
  const dir = assetsDirFor(path);
  if (!entries.some((e) => e.kind === 'dir' && e.path === dir)) return null;
  if (entries.some((e) => e.path !== path && e.kind === 'file' && isNotePath(e.path) && assetsDirFor(e.path) === dir)) return null;
  if (target !== null && assetsDirFor(target) !== dir) assertFree(entries, assetsDirFor(target), dir);
  return dir;
}

async function renameNote(storage: Storage, entries: StorageEntry[], path: string, target: string): Promise<void> {
  const assets = ownAssets(entries, path, target);
  await storage.rename(path, target);
  if (assets && assetsDirFor(target) !== assets) await storage.rename(assets, assetsDirFor(target));
}

/** Removes a note (with its assets folder) or a folder. */
export async function removeEntry(storage: Storage, path: string, kind: 'dir' | 'note'): Promise<void> {
  const assets = kind === 'note' ? ownAssets(await storage.list(), path, null) : null;
  await storage.remove(path);
  if (assets) await storage.remove(assets);
}

/**
 * Copies a note with its assets into `targetDir` ('' = DocRoot) under a free name. Relative links keep their
 * targets, images point to the copied assets, and the copy counts as newly created. Returns its path.
 */
export async function copyNote(storage: Storage, path: string, targetDir: string, now = new Date()): Promise<string> {
  const entries = await storage.list();
  const taken = childNames(entries, targetDir);
  const lower = new Set(taken.map((n) => n.toLowerCase()));
  let name = uniqueName(basename(path), taken);
  // The assets folder of the new name must be free too, or the copy would share it.
  while (lower.has(basename(assetsDirFor(name)).toLowerCase())) {
    taken.push(name);
    name = uniqueName(basename(path), taken);
  }
  const target = joinDocRootPath(targetDir, name);
  const assets = assetsDirFor(path);
  const copied = entries.filter((e) => e.kind === 'file' && e.path.startsWith(`${assets}/`)).map((e) => assetsDirFor(target) + e.path.slice(assets.length));
  assertPathLength(storage.root, target, ...copied);
  let content = await storage.readText(path);
  const moves: Moves = [[path, target]];
  if (entries.some((e) => e.kind === 'dir' && e.path === assets)) {
    moves.push([assets, assetsDirFor(target)]);
    for (const e of entries) {
      if (e.kind === 'file' && e.path.startsWith(`${assets}/`)) await storage.copy(e.path, assetsDirFor(target) + e.path.slice(assets.length));
    }
  }
  content = rewriteLinks(content, path, target, moves);
  const parts = splitNote(content);
  if (/<\/head\s*>/i.test(parts.prefix)) {
    content = joinNote({ ...parts, prefix: setMeta(setMeta(parts.prefix, 'created', isoTimestamp(now)), 'modified', '') });
  }
  await storage.writeText(target, content, '');
  return target;
}

/** Creates a note titled `title` in `dir`; a taken file name gets a number. `lang` is the `<html lang>` of the new note. Returns the path. */
export async function createNote(storage: Storage, dir: string, title: string, author = '', now = new Date(), lang = 'cs'): Promise<string> {
  const clean = title.trim();
  // Leading dots would hide the file from the tree.
  const name = uniqueName(noteFileName(clean.replace(/^\.+/, '')), childNames(await storage.list(), dir));
  const path = joinDocRootPath(dir, name);
  assertPathLength(storage.root, path);
  await storage.writeText(path, htmlFormat.newDocument(clean || fileStemFromTitle(clean), { author, now, lang }), '');
  return path;
}

export async function createFolder(storage: Storage, dir: string, name: string): Promise<string> {
  assertName(name, 'dir');
  const path = joinDocRootPath(dir, name);
  assertFree(await storage.list(), path, '');
  assertPathLength(storage.root, path);
  await storage.mkdir(path);
  return path;
}

const noteExtension = (name: string) => (isNotePath(name) ? name.slice(name.lastIndexOf('.')) : NOTE_EXT);

/** The path a rename would lead to; rejects a name that is not allowed. */
function renameTarget(path: string, kind: 'dir' | 'note', newName: string): string {
  assertName(newName, kind === 'note' ? 'file' : 'dir');
  return joinDocRootPath(dirname(path), newName + (kind === 'note' ? noteExtension(basename(path)) : ''));
}

/**
 * Why `renameEntry` would refuse the name, or null; lets a dialog report it while the name can still be changed.
 * `root` is the DocRoot location on disk (see `Storage.root`).
 */
export function renameProblem(entries: StorageEntry[], path: string, kind: 'dir' | 'note', newName: string, root = ''): DocRootOpError | null {
  try {
    const target = renameTarget(path, kind, newName);
    if (target === path) return null;
    assertFree(entries, target, path);
    if (kind === 'note') ownAssets(entries, path, target);
    assertMoveLength(entries, root, path, target);
    return null;
  } catch (e) {
    if (e instanceof DocRootOpError) return e;
    throw e;
  }
}

/**
 * Renames a note or folder in place; for a note `newName` is given without extension.
 * A <title> that matched the old file name follows the new one. Returns the new path.
 */
export async function renameEntry(storage: Storage, path: string, kind: 'dir' | 'note', newName: string): Promise<string> {
  const oldName = basename(path);
  const ext = kind === 'note' ? noteExtension(oldName) : '';
  const target = renameTarget(path, kind, newName);
  if (target === path) return path;
  const entries = await storage.list();
  assertFree(entries, target, path);
  assertMoveLength(entries, storage.root, path, target);
  if (kind === 'note') await renameNote(storage, entries, path, target);
  else await storage.rename(path, target);
  if (kind === 'note') {
    await updateText(storage, target, (content) => {
      const parts = splitNote(content);
      const followed = parts.prefix && readTitle(parts.prefix) === oldName.slice(0, oldName.length - ext.length);
      return followed ? joinNote({ ...parts, prefix: setTitle(parts.prefix, newName) }) : content;
    });
  }
  return target;
}

/** Moves a note or folder into `targetDir` ('' = DocRoot). Returns the new path. */
export async function moveEntry(storage: Storage, path: string, targetDir: string): Promise<string> {
  if (targetDir === path || targetDir.startsWith(`${path}/`)) throw new DocRootOpError('into-itself', path);
  const target = joinDocRootPath(targetDir, basename(path));
  if (target === path) return path;
  const entries = await storage.list();
  assertFree(entries, target, path);
  assertMoveLength(entries, storage.root, path, target);
  if (isNotePath(path) && entries.some((e) => e.path === path && e.kind === 'file')) await renameNote(storage, entries, path, target);
  else await storage.rename(path, target);
  return target;
}
