// Category settings (T143, T173): YAML in a hidden file inside the category directory. `description` tells people and LLMs what belongs in the category;
// `semantic_search: false` leaves the category and everything below it out of the semantic index. Other keys are kept as they are.
import { Document, isMap, parseDocument } from 'yaml';
import { forEachLimit, IO_CONCURRENCY } from './concurrency';
import { joinDocRootPath } from './paths';
import type { Storage, StorageEntry } from './storage';

export const FOLDER_META_FILE = '.notwik.yaml';

export interface FolderMeta {
  description: string;
  /** False = the folder and its subfolders stay out of the semantic search. */
  semanticSearch: boolean;
}

export class FolderMetaError extends Error {}

const EMPTY: FolderMeta = { description: '', semanticSearch: true };

/** The settings in a file's text; a damaged file or wrong value types read as the defaults. */
export function parseFolderMeta(text: string): FolderMeta {
  const doc = parseDocument(text);
  if (doc.errors.length || !isMap(doc.contents)) return { ...EMPTY };
  const description = doc.get('description');
  return { description: typeof description === 'string' ? description.trim() : '', semanticSearch: doc.get('semantic_search') !== false };
}

const metaPath = (dir: string) => joinDocRootPath(dir, FOLDER_META_FILE);

async function exists(storage: Storage, path: string): Promise<boolean> {
  return (await storage.list()).some((e) => e.kind === 'file' && e.path === path);
}

/** The settings of `dir` ('' = the DocRoot); the defaults when it has no file. */
export async function readFolderMeta(storage: Storage, dir: string): Promise<FolderMeta> {
  const path = metaPath(dir);
  return (await exists(storage, path)) ? parseFolderMeta(await storage.readText(path)) : { ...EMPTY };
}

/**
 * Changes the given settings of `dir` and keeps the rest of the file. A blank description and `semanticSearch: true` remove their keys;
 * a file left with no keys is removed. A file that is not valid YAML is not overwritten.
 */
export async function writeFolderMeta(storage: Storage, dir: string, change: Partial<FolderMeta>): Promise<void> {
  const path = metaPath(dir);
  const present = await exists(storage, path);
  const doc = present ? parseDocument(await storage.readText(path)) : new Document({});
  if (doc.errors.length || (doc.contents !== null && !isMap(doc.contents))) throw new FolderMetaError(`${path} is not a YAML mapping: ${doc.errors[0]?.message ?? 'fix or remove the file'}`);
  if (doc.contents === null) doc.contents = doc.createNode({});
  if (change.description !== undefined) {
    const text = change.description.trim();
    if (text) doc.set('description', text);
    else doc.delete('description');
  }
  if (change.semanticSearch !== undefined) {
    if (change.semanticSearch) doc.delete('semantic_search');
    else doc.set('semantic_search', false);
  }
  if (isMap(doc.contents) && doc.contents.items.length === 0) {
    if (present) await storage.remove(path);
    return;
  }
  await storage.writeText(path, String(doc));
}

/** What each settings file said when it was read, so that a refresh after every saved note reads only changed files (T199). */
const excludedCache = new WeakMap<Storage, Map<string, { stamp: string; excluded: boolean }>>();

/** Folders whose settings say `semantic_search: false`, sorted; '' (the DocRoot) is never one of them. */
export async function semanticExcludedFolders(storage: Storage, entries: StorageEntry[]): Promise<string[]> {
  const files = entries.filter((e) => e.kind === 'file' && (e.path === FOLDER_META_FILE || e.path.endsWith(`/${FOLDER_META_FILE}`)));
  const out: string[] = [];
  const before = excludedCache.get(storage);
  const known = new Map<string, { stamp: string; excluded: boolean }>();
  await forEachLimit(files, IO_CONCURRENCY, async (file) => {
    const dir = file.path.slice(0, Math.max(0, file.path.length - FOLDER_META_FILE.length - 1));
    if (!dir) return;
    const stamp = `${file.modified}:${file.size}`;
    let read = before?.get(file.path);
    if (read?.stamp !== stamp) {
      try {
        read = { stamp, excluded: !parseFolderMeta(await storage.readText(file.path)).semanticSearch };
      } catch {
        return; // Removed meanwhile.
      }
    }
    known.set(file.path, read);
    if (read.excluded) out.push(dir);
  });
  excludedCache.set(storage, known);
  return out.sort();
}
