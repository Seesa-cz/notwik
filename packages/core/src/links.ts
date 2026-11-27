// Links between notes (D3, spec T2 §4): find and rewrite <a href> in raw note text, resolve relative paths.
import { decodeEntities, parseAttrs, readTitle } from './meta';
import { splitNote } from './note';
import { dirname, isNotePath } from './paths';
import type { Storage, StorageEntry } from './storage';
import { remapPath } from './vault-ops';

export interface AnchorHref {
  /** Attribute value with entities decoded. */
  href: string;
  /** Position of the raw value in the source. */
  start: number;
  end: number;
  quoted: boolean;
}

export interface LinkTarget {
  /** Vault-relative path of the linked file. */
  path: string;
  /** '?…' and '#…' part of the href, as written. */
  suffix: string;
}

// Comments and raw-text elements are skipped; other tags are consumed so that '<a' inside an attribute is ignored.
const TOKEN_RE =
  /<!--[\s\S]*?-->|<(style|script|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi;

export function findAnchors(source: string): AnchorHref[] {
  const out: AnchorHref[] = [];
  for (const m of source.matchAll(TOKEN_RE)) {
    if (!/^<a[\s/]/i.test(m[0])) continue;
    const attr = parseAttrs(m[0]).find((a) => a.name === 'href');
    if (!attr) continue;
    out.push({
      href: decodeEntities(attr.value),
      start: m.index! + attr.valueStart,
      end: m.index! + attr.valueEnd,
      quoted: attr.quote !== '',
    });
  }
  return out;
}

export function isExternalHref(href: string): boolean {
  return /^\s*([a-z][a-z0-9+.-]*:|[/\\]{2})/i.test(href);
}

function decodeSegment(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** Target of a relative href written in the note `from`; null for external, in-page and outside-vault links. */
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

/**
 * Rewrites the hrefs of a note that now lives at `newPath` (was `oldPath`) after `from` was renamed to `to`.
 * Covers links to moved files and the relative links of a moved note. Only the changed values differ.
 */
export function rewriteLinks(content: string, oldPath: string, newPath: string, from: string, to: string): string {
  let out = '';
  let done = 0;
  for (const a of findAnchors(content)) {
    const target = resolveHref(oldPath, a.href);
    if (!target) continue;
    const wanted = remapPath(target.path, from, to);
    if (resolveHref(newPath, a.href)?.path === wanted) continue;
    const value = relativeHref(newPath, wanted, target.suffix)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    out += content.slice(done, a.start) + (a.quoted ? value : `"${value}"`);
    done = a.end;
  }
  return out + content.slice(done);
}

/** Call after `from` was renamed to `to`: updates every affected note. Returns the paths written. */
export async function updateLinksAfterMove(storage: Storage, from: string, to: string): Promise<string[]> {
  const written: string[] = [];
  const failed: string[] = [];
  for (const entry of await storage.list()) {
    if (entry.kind !== 'file' || !isNotePath(entry.path)) continue;
    try {
      const oldPath = remapPath(entry.path, to, from);
      const content = await storage.readText(entry.path);
      const next = rewriteLinks(content, oldPath, entry.path, from, to);
      if (next !== content) {
        await storage.writeText(entry.path, next);
        written.push(entry.path);
      }
    } catch {
      // One unreadable note must not leave the others with stale links.
      failed.push(entry.path);
    }
  }
  if (failed.length) throw new LinkUpdateError(failed);
  return written;
}

export class LinkUpdateError extends Error {
  constructor(readonly paths: string[]) {
    super(`links not updated in: ${paths.join(', ')}`);
  }
}

export interface IndexedNote {
  path: string;
  title: string;
}

interface Indexed extends IndexedNote {
  stamp: string;
  links: { href: string; target: string }[];
}

/** Forward links and backlinks of all notes; `update` re-reads only notes whose size or time changed. */
export class LinkIndex {
  private index = new Map<string, Indexed>();
  private files = new Set<string>();

  async update(storage: Storage, entries: StorageEntry[]): Promise<void> {
    this.files = new Set(entries.filter((e) => e.kind === 'file').map((e) => e.path));
    const dirs = entries.filter((e) => e.kind === 'dir').map((e) => e.path);
    dirs.forEach((d) => this.files.add(d));
    const next = new Map<string, Indexed>();
    for (const e of entries) {
      if (e.kind !== 'file' || !isNotePath(e.path)) continue;
      const stamp = `${e.modified}:${e.size}`;
      const known = this.index.get(e.path);
      if (known?.stamp === stamp) {
        next.set(e.path, known);
        continue;
      }
      try {
        next.set(e.path, this.parse(e.path, stamp, await storage.readText(e.path)));
      } catch {
        // Unreadable (e.g. not UTF-8) or removed meanwhile: leave it out and retry next time.
      }
    }
    this.index = next;
  }

  get notes(): IndexedNote[] {
    return [...this.index.values()].map(({ path, title }) => ({ path, title }));
  }

  /** Notes linking to `path`, sorted by path. */
  backlinks(path: string): IndexedNote[] {
    return [...this.index.values()]
      .filter((n) => n.path !== path && n.links.some((l) => l.target === path))
      .map((n) => ({ path: n.path, title: n.title }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  /** Hrefs in `path` pointing to files that do not exist. */
  broken(path: string): string[] {
    const links = this.index.get(path)?.links ?? [];
    return [...new Set(links.filter((l) => !this.files.has(l.target)).map((l) => l.href))];
  }

  private parse(path: string, stamp: string, content: string): Indexed {
    const parts = splitNote(content);
    const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.html?$/i, '');
    const links = findAnchors(parts.body).flatMap((a) => {
      const target = resolveHref(path, a.href);
      return target ? [{ href: a.href, target: target.path }] : [];
    });
    return { path, stamp, title: readTitle(parts.prefix) || name, links };
  }
}

/** Notes whose title or path contain every word of the query (case and diacritics ignored). */
export function searchNotes(notes: IndexedNote[], query: string, limit = 20): IndexedNote[] {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  return notes
    .filter((n) => words.every((w) => fold(`${n.title} ${n.path}`).includes(w)))
    .sort((a, b) => a.title.localeCompare(b.title, 'cs'))
    .slice(0, limit);
}
