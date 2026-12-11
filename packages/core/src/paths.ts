// DocRoot-relative paths and OneDrive-safe file names (spec T2 §2, §3).
import type { StorageEntry } from './storage';

export const NOTE_EXT = '.html';
export const ASSETS_SUFFIX = '.assets';
/** OneDrive limit for the full decoded path from the drive root. */
export const MAX_ONEDRIVE_PATH = 400;

const FORBIDDEN_CHARS = /["*:<>?/\\|\u0000-\u001f]/g;
const HAS_FORBIDDEN_CHAR = /["*:<>?/\\|\u0000-\u001f]/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const ONEDRIVE_RESERVED = /^(\.lock|desktop\.ini)$|^~\$|_vti_/i;

export class PathError extends Error {}

/** Normalizes a DocRoot-relative path to 'a/b/c.html'; rejects absolute paths and '..'. */
export function normalizeDocRootPath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter((p) => p !== '' && p !== '.');
  if (/^([a-z]:|\/)/i.test(path.replace(/\\/g, '/'))) throw new PathError(`absolute path not allowed: ${path}`);
  if (parts.some((p) => p === '..')) throw new PathError(`'..' not allowed: ${path}`);
  return parts.join('/');
}

export function joinDocRootPath(...parts: string[]): string {
  // '' stands for the DocRoot and must not produce a leading slash.
  return normalizeDocRootPath(parts.filter((p) => p !== '').join('/'));
}

export function dirname(path: string): string {
  const p = normalizeDocRootPath(path);
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

export function basename(path: string): string {
  const p = normalizeDocRootPath(path);
  return p.slice(p.lastIndexOf('/') + 1);
}

/** Reason why a single path segment is not a valid file or folder name, or null when valid. */
export function invalidNameReason(name: string): string | null {
  if (name === '') return 'empty name';
  if (HAS_FORBIDDEN_CHAR.test(name)) return 'forbidden character';
  if (/^\s|\s$/.test(name)) return 'leading or trailing space';
  if (name.endsWith('.')) return 'trailing dot';
  if (WINDOWS_RESERVED.test(name)) return 'reserved Windows name';
  if (ONEDRIVE_RESERVED.test(name)) return 'reserved OneDrive name';
  return null;
}

/** Reason why a DocRoot path is invalid (any segment or total length incl. DocRoot), or null. */
export function invalidPathReason(path: string, docRootOnDrive = ''): string | null {
  let p: string;
  try { p = normalizeDocRootPath(path); } catch (e) { return (e as Error).message; }
  for (const seg of p.split('/')) {
    const r = invalidNameReason(seg);
    if (r) return `${r}: ${seg}`;
  }
  if (pathTooLong(p, docRootOnDrive)) return `path longer than ${MAX_ONEDRIVE_PATH} characters`;
  return null;
}

/**
 * Whether `root` + '/' + `path` exceeds the OneDrive limit. `root` may be a Windows path; its
 * extended-length prefix (\\?\) is not part of the path the user and OneDrive see.
 */
export function pathTooLong(path: string, root = ''): boolean {
  const base = root.replace(/^\\\\\?\\/, '').replace(/[\\/]+$/, '');
  return (base ? base.length + 1 : 0) + path.length > MAX_ONEDRIVE_PATH;
}

/** File name stem suggested from a note title; forbidden characters become '-'. */
export function fileStemFromTitle(title: string): string {
  let stem = title.replace(FORBIDDEN_CHARS, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (stem === '') stem = 'Untitled';
  if (WINDOWS_RESERVED.test(stem) || ONEDRIVE_RESERVED.test(stem)) stem = `${stem}-note`;
  return stem.slice(0, 200).replace(/[. ]+$/, '');
}

export function noteFileName(title: string): string {
  return fileStemFromTitle(title) + NOTE_EXT;
}

/** Names of the entries directly inside `dir` ('' = DocRoot). */
export function childNames(entries: StorageEntry[], dir: string): string[] {
  return entries.filter((e) => dirname(e.path) === dir).map((e) => basename(e.path));
}

/** First free name 'Stem.html', 'Stem 2.html', … among existing names (case-insensitive like Windows/OneDrive). */
export function uniqueName(name: string, existing: Iterable<string>): string {
  const taken = new Set(Array.from(existing, (n) => n.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) {
    const candidate = `${stem} ${i}${ext}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** File name of a note without its extension, e.g. 'a/Topic.html' → 'Topic'. */
export function noteStem(path: string): string {
  return basename(path).replace(/\.(html?|md)$/i, '');
}

/** An editable note (.html). */
export function isNotePath(path: string): boolean {
  return /\.html?$/i.test(path);
}

/** A read-only Markdown note (T145). */
export function isMarkdownPath(path: string): boolean {
  return /\.md$/i.test(path);
}

/** A file the app shows, indexes and searches: a note or a Markdown note. */
export function isDocumentPath(path: string): boolean {
  return isNotePath(path) || isMarkdownPath(path);
}

/** '<dir>/Topic.html' → '<dir>/Topic.assets' (D2). */
export function assetsDirFor(notePath: string): string {
  return normalizeDocRootPath(notePath).replace(/\.html?$/i, '') + ASSETS_SUFFIX;
}

/**
 * The folder of `folders` that `path` is or lies in, or null (T141: folders left out of the semantic search). Case is ignored, as for the
 * MCP write folder: Windows and OneDrive treat names that differ only in case as the same.
 */
export function containingFolder(path: string, folders: readonly string[]): string | null {
  const target = path.toLowerCase();
  return folders.find((f) => { const dir = f.toLowerCase(); return target === dir || target.startsWith(`${dir}/`); }) ?? null;
}

/** New location of `path` after `from` was renamed to `to` (also for entries inside a renamed folder). */
export function remapPath(path: string, from: string, to: string): string {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
}
