// Links between notes (D3, spec T2 §4): find and rewrite <a href> in raw note text, resolve relative paths.
import { forEachLimit, IO_CONCURRENCY } from './concurrency';
import { TagScanner } from './html-scan';
import { decodeEntities, escapeAttr, parseAttrs } from './meta';
import { assetsDirFor, dirname, isNotePath, remapPath } from './paths';
import type { Storage } from './storage';

export interface AnchorHref {
  /** Attribute value with entities decoded. */
  href: string;
  /** Position of the raw value in the source. */
  start: number;
  end: number;
  quoted: boolean;
}

export interface LinkTarget {
  /** DocRoot-relative path of the linked file. */
  path: string;
  /** '?…' and '#…' part of the href, as written. */
  suffix: string;
}

const TAG_START = /<([a-z][^\s/<>"']*)/iy;
const RAW_TEXT = new Set(['style', 'script', 'textarea', 'title']);

/** Opening tags with their position. Comments and raw-text elements are skipped; a '<a' inside an attribute is not a tag. */
function* tags(source: string): Generator<{ index: number; tag: string }> {
  const scanner = new TagScanner(source);
  let next = 0;
  for (let at = source.indexOf('<'); at >= 0; at = source.indexOf('<', next)) {
    next = at + 1;
    if (source.startsWith('<!--', at)) {
      next = Math.max(next, scanner.commentEnd(at + 4));
      continue;
    }
    TAG_START.lastIndex = at;
    const name = TAG_START.exec(source)?.[1].toLowerCase();
    const end = name ? scanner.tagEnd(at + 2) : -1;
    if (!name || end < 0) continue;
    next = RAW_TEXT.has(name) ? Math.max(end, scanner.elementEnd(name, end)) : end;
    yield { index: at, tag: source.slice(at, end) };
  }
}

const ANCHOR_START = /^<a[\s/]/i;
const IMG_START = /^<img[\s/]/i;

/** Single-pass scan collecting both `<a href>` and `<img src>` references in document order. */
export function findLinksAndImages(source: string): { anchors: AnchorHref[]; images: AnchorHref[]; all: AnchorHref[] } {
  const anchors: AnchorHref[] = [];
  const images: AnchorHref[] = [];
  const all: AnchorHref[] = [];
  for (const { index, tag } of tags(source)) {
    const isAnchor = ANCHOR_START.test(tag);
    if (!isAnchor && !IMG_START.test(tag)) continue;
    const attrName = isAnchor ? 'href' : 'src';
    const attr = parseAttrs(tag).find((a) => a.name === attrName);
    if (!attr) continue;
    const ref: AnchorHref = {
      href: decodeEntities(attr.value),
      start: index + attr.valueStart,
      end: index + attr.valueEnd,
      quoted: attr.quote !== '',
    };
    (isAnchor ? anchors : images).push(ref);
    all.push(ref);
  }
  return { anchors, images, all };
}

export function findAnchors(source: string): AnchorHref[] {
  return findRefs(source, ANCHOR_START, 'href');
}

export function findImages(source: string): AnchorHref[] {
  return findRefs(source, IMG_START, 'src');
}

function findRefs(source: string, start: RegExp, name: 'href' | 'src'): AnchorHref[] {
  const out: AnchorHref[] = [];
  for (const { index, tag } of tags(source)) {
    if (!start.test(tag)) continue;
    const attr = parseAttrs(tag).find((a) => a.name === name);
    if (!attr) continue;
    out.push({
      href: decodeEntities(attr.value),
      start: index + attr.valueStart,
      end: index + attr.valueEnd,
      quoted: attr.quote !== '',
    });
  }
  return out;
}

export function isExternalHref(href: string): boolean {
  return /^\s*([a-z][a-z0-9+.-]*:|[/\\]{2})/i.test(href);
}

/** Percent-decodes one path segment; a malformed one stays as written. */
export function decodeSegment(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** Target of a relative href written in the note `from`; null for external, in-page and outside-DocRoot links. */
export function resolveHref(from: string, href: string): LinkTarget | null {
  const value = href.trim();
  if (value === '' || value.startsWith('#') || value.startsWith('?') || value.startsWith('/') || isExternalHref(value)) return null;
  const cut = value.search(/[?#]/);
  const pathPart = cut < 0 ? value : value.slice(0, cut);
  const parts = dirname(from).split('/').filter(Boolean);
  for (const segment of pathPart.replace(/\\/g, '/').split('/').map(decodeSegment)) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.length ? { path: parts.join('/'), suffix: cut < 0 ? '' : value.slice(cut) } : null;
}

/** Percent-encoded href leading from the note `from` to the file `to`. */
export function relativeHref(from: string, to: string, suffix = ''): string {
  const base = dirname(from).split('/').filter(Boolean);
  const target = to.split('/');
  let same = 0;
  while (same < base.length && same < target.length - 1 && base[same] === target[same]) same++;
  const encode = (s: string) => encodeURIComponent(s).replace(/'/g, '%27');
  return [...base.slice(same).map(() => '..'), ...target.slice(same).map(encode)].join('/') + suffix;
}

/** [from, to] pairs of renamed files or folders. */
export type Moves = [string, string][];

const remapAll = (path: string, moves: Moves): string => moves.reduce((p, [from, to]) => remapPath(p, from, to), path);

/**
 * Rewrites link hrefs and image sources of a note that now lives at `newPath` (was `oldPath`) after `moves`.
 * Covers references to moved files and the relative ones of a moved note. Only the changed values differ.
 */
export function rewriteLinks(content: string, oldPath: string, newPath: string, moves: Moves): string {
  let out = '';
  let done = 0;
  for (const a of findLinksAndImages(content).all) {
    const target = resolveHref(oldPath, a.href);
    if (!target) continue;
    const wanted = remapAll(target.path, moves);
    if (resolveHref(newPath, a.href)?.path === wanted) continue;
    // The original value may be in single quotes.
    const value = escapeAttr(relativeHref(newPath, wanted, target.suffix)).replace(/'/g, '&#39;');
    out += content.slice(done, a.start) + (a.quoted ? value : `"${value}"`);
    done = a.end;
  }
  return out + content.slice(done);
}

/** Call after `from` was renamed to `to`: updates every affected note. Returns the paths written. */
export async function updateLinksAfterMove(storage: Storage, from: string, to: string): Promise<string[]> {
  const entries = await storage.list();
  const moves: Moves = [[from, to]];
  const entryPaths = new Set(entries.map((e) => e.path));
  // The assets folder of a renamed note moves with it (see doc-root-ops).
  if (isNotePath(from) && !entryPaths.has(assetsDirFor(from)) && entryPaths.has(assetsDirFor(to))) moves.push([assetsDirFor(from), assetsDirFor(to)]);
  const back: Moves = moves.map(([a, b]) => [b, a]);
  const noteEntries = entries.filter((e) => e.kind === 'file' && isNotePath(e.path));
  const writtenFlags = new Array<boolean>(noteEntries.length).fill(false);
  const failedFlags = new Array<boolean>(noteEntries.length).fill(false);
  await forEachLimit(noteEntries, IO_CONCURRENCY, async (entry, idx) => {
    try {
      const oldPath = remapAll(entry.path, back);
      const content = await storage.readText(entry.path);
      const next = rewriteLinks(content, oldPath, entry.path, moves);
      if (next !== content) {
        await storage.writeText(entry.path, next);
        writtenFlags[idx] = true;
      }
    } catch {
      // One unreadable note must not leave the others with stale links.
      failedFlags[idx] = true;
    }
  });
  const failed = noteEntries.filter((_, i) => failedFlags[i]).map((e) => e.path);
  if (failed.length) throw new LinkUpdateError(failed);
  return noteEntries.filter((_, i) => writtenFlags[i]).map((e) => e.path);
}

export class LinkUpdateError extends Error {
  constructor(readonly paths: string[]) {
    super(`links not updated in: ${paths.join(', ')}`);
  }
}
