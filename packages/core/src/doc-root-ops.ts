// User operations on notes and folders: create, rename, move; validation and collision checks.
import { isoTimestamp, readTitle, setTitle, newNoteDocument } from './meta';
import { joinNote, splitNote } from './note';
import {
  NOTE_EXT, assetsDirFor, basename, dirname, fileStemFromTitle, invalidNameReason, isNotePath, joinDocRootPath, noteFileName, uniqueName,
} from './paths';
import type { Storage, StorageEntry } from './storage';
import { isHiddenName } from './tree';

export type DocRootOpCode = 'invalid-name' | 'hidden-name' | 'exists' | 'into-itself';

export class DocRootOpError extends Error {
  constructor(readonly code: DocRootOpCode, readonly detail: string) {
    super(`${code}: ${detail}`);
  }
}

function childNames(entries: StorageEntry[], dir: string): string[] {
  return entries.filter((e) => dirname(e.path) === dir).map((e) => basename(e.path));
}

function assertName(name: string, kind: 'file' | 'dir'): void {
  const reason = invalidNameReason(name);
  if (reason) throw new DocRootOpError('invalid-name', reason);
  if (isHiddenName(name, kind)) throw new DocRootOpError('hidden-name', name);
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

/** Creates a note titled `title` in `dir`; a taken file name gets a number. Returns the path. */
export async function createNote(storage: Storage, dir: string, title: string, author = '', now = new Date()): Promise<string> {
  const clean = title.trim();
  // Leading dots would hide the file from the tree.
  const name = uniqueName(noteFileName(clean.replace(/^\.+/, '')), childNames(await storage.list(), dir));
  const path = joinDocRootPath(dir, name);
  await storage.writeText(path, newNoteDocument(clean || fileStemFromTitle(clean), [], 'cs', { author, created: isoTimestamp(now) }));
  return path;
}

export async function createFolder(storage: Storage, dir: string, name: string): Promise<string> {
  assertName(name, 'dir');
  const path = joinDocRootPath(dir, name);
  assertFree(await storage.list(), path, '');
  await storage.mkdir(path);
  return path;
}

/**
 * Renames a note or folder in place; for a note `newName` is given without extension.
 * A <title> that matched the old file name follows the new one. Returns the new path.
 */
export async function renameEntry(storage: Storage, path: string, kind: 'dir' | 'note', newName: string): Promise<string> {
  const oldName = basename(path);
  const ext = kind === 'note' ? (isNotePath(oldName) ? oldName.slice(oldName.lastIndexOf('.')) : NOTE_EXT) : '';
  assertName(newName, kind === 'note' ? 'file' : 'dir');
  const target = joinDocRootPath(dirname(path), newName + ext);
  if (target === path) return path;
  const entries = await storage.list();
  assertFree(entries, target, path);
  if (kind === 'note') await renameNote(storage, entries, path, target);
  else await storage.rename(path, target);
  if (kind === 'note') {
    const parts = splitNote(await storage.readText(target));
    if (parts.prefix && readTitle(parts.prefix) === oldName.slice(0, oldName.length - ext.length)) {
      await storage.writeText(target, joinNote({ ...parts, prefix: setTitle(parts.prefix, newName) }));
    }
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
  if (isNotePath(path) && entries.some((e) => e.path === path && e.kind === 'file')) await renameNote(storage, entries, path, target);
  else await storage.rename(path, target);
  return target;
}

/** New location of `path` after `from` was renamed to `to` (also for entries inside a renamed folder). */
export function remapPath(path: string, from: string, to: string): string {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
}
