// Note metadata in <head>: <title> and <meta> elements (tags D6, properties); edits touch only those elements.
import { openTags } from './html-scan';

export class NoteFormatError extends Error {}

const ATTR_RE = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const HEAD_CLOSE_RE = /<\/head\s*>/i;

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·',
  laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bdquo: '„',
  larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔',
  times: '×', divide: '÷', plusmn: '±', deg: '°', copy: '©', reg: '®', trade: '™', euro: '€',
};

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** For a double-quoted attribute; single quotes are left as they are. */
export function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, '&quot;');
}

export interface Attr { name: string; value: string; start: number; end: number; valueStart: number; valueEnd: number; quote: string }

export function parseAttrs(tag: string): Attr[] {
  const inner = tag.replace(/^<[a-z]+/i, '');
  const offset = tag.length - inner.length;
  const attrs: Attr[] = [];
  for (const m of inner.matchAll(ATTR_RE)) {
    const raw = m[2] ?? m[3] ?? m[4] ?? '';
    const quote = m[2] !== undefined ? '"' : m[3] !== undefined ? "'" : '';
    const start = offset + m.index!;
    const end = start + m[0].length;
    const valueEnd = m[2] !== undefined || m[3] !== undefined ? end - 1 : end;
    attrs.push({ name: m[1].toLowerCase(), value: raw, start, end, valueStart: valueEnd - raw.length, valueEnd, quote });
  }
  return attrs;
}

/** <meta> names of the note properties besides tags. */
export type PropertyName = 'author' | 'status' | 'created' | 'modified';
export type NoteProperties = Record<PropertyName, string>;

function findMeta(prefix: string, name: string): { index: number; tag: string; content?: Attr } | null {
  for (const { index, tag } of openTags(prefix, 'meta')) {
    const attrs = parseAttrs(tag);
    if (attrs.some((a) => a.name === 'name' && a.value.trim().toLowerCase() === name)) {
      return { index, tag, content: attrs.find((a) => a.name === 'content') };
    }
  }
  return null;
}

/** Indentation used by the element just before </head>, so inserted lines match the file style. */
function insertBeforeHeadClose(prefix: string, element: string): string {
  const close = HEAD_CLOSE_RE.exec(prefix);
  if (!close) throw new NoteFormatError('note has no </head>');
  const before = prefix.slice(0, close.index);
  const indent = /\n([ \t]*)<[^\n]*\n?$/.exec(before)?.[1] ?? '  ';
  const sep = before.endsWith('\n') ? '' : '\n';
  return `${before}${sep}${indent}${element}\n${prefix.slice(close.index)}`;
}

/** Range of the text inside <title>, or null without a complete element. */
function findTitle(prefix: string): { start: number; end: number } | null {
  for (const { index, tag } of openTags(prefix, 'title')) {
    const start = index + tag.length;
    const length = prefix.slice(start).search(/<\/title\s*>/i);
    return length < 0 ? null : { start, end: start + length };
  }
  return null;
}

export function readTitle(prefix: string): string | null {
  const title = findTitle(prefix);
  return title ? decodeEntities(prefix.slice(title.start, title.end)).trim() : null;
}

export function setTitle(prefix: string, title: string): string {
  const found = findTitle(prefix);
  if (!found) return insertBeforeHeadClose(prefix, `<title>${escapeText(title)}</title>`);
  return prefix.slice(0, found.start) + escapeText(title) + prefix.slice(found.end);
}

export function parseTags(content: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of content.split(',')) {
    const tag = raw.trim();
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      tags.push(tag);
    }
  }
  return tags;
}

/** Content of <meta name="...">, '' when missing. */
export function readMeta(prefix: string, name: string): string {
  const content = findMeta(prefix, name)?.content;
  return content ? decodeEntities(content.value) : '';
}

/** Writes the content of <meta name="...">; inserts the element when missing and the value is non-empty. */
export function setMeta(prefix: string, name: string, text: string): string {
  const value = escapeAttr(text);
  const meta = findMeta(prefix, name);
  if (!meta) {
    return value ? insertBeforeHeadClose(prefix, `<meta name="${name}" content="${value}">`) : prefix;
  }
  const tagStart = meta.index;
  if (meta.content) {
    const c = meta.content;
    const replacement = c.quote === "'" ? value.replace(/'/g, '&#39;') : c.quote ? value : `"${value}"`;
    return prefix.slice(0, tagStart + c.valueStart) + replacement + prefix.slice(tagStart + c.valueEnd);
  }
  const insertAt = tagStart + meta.tag.slice(0, -1).replace(/\/$/, '').trimEnd().length;
  return `${prefix.slice(0, insertAt)} content="${value}"${prefix.slice(insertAt)}`;
}

export function readTags(prefix: string): string[] {
  return parseTags(readMeta(prefix, 'keywords'));
}

/** Writes tags into <meta name="keywords">. */
export function setTags(prefix: string, tags: string[]): string {
  return setMeta(prefix, 'keywords', parseTags(tags.join(',')).join(', '));
}

function readAllMeta(prefix: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const { tag } of openTags(prefix, 'meta')) {
    const attrs = parseAttrs(tag);
    const nameAttr = attrs.find((a) => a.name === 'name');
    if (!nameAttr) continue;
    const key = nameAttr.value.trim().toLowerCase();
    if (out.has(key)) continue;
    const content = attrs.find((a) => a.name === 'content');
    out.set(key, content ? decodeEntities(content.value) : '');
  }
  return out;
}

export function readProperties(prefix: string): NoteProperties {
  const all = readAllMeta(prefix);
  return {
    author: all.get('author') ?? '',
    status: all.get('status') ?? '',
    created: all.get('created') ?? '',
    modified: all.get('modified') ?? '',
  };
}

/** Local time as ISO 8601 with the UTC offset, e.g. '2026-11-28T18:30:00+01:00'. */
export function isoTimestamp(date: Date): string {
  const two = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
    + `T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
    + `${offset < 0 ? '-' : '+'}${two(offset / 60)}:${two(offset % 60)}`;
}

/** New note document following spec T2 §2. */
export function newNoteDocument(
  title: string, tags: string[] = [], lang = 'cs', properties: Partial<NoteProperties> = {},
): string {
  const keywords = parseTags(tags.join(','));
  return [
    '<!DOCTYPE html>',
    `<html lang="${escapeAttr(lang)}">`,
    '<head>',
    '  <meta charset="utf-8">',
    `  <title>${escapeText(title)}</title>`,
    ...(keywords.length ? [`  <meta name="keywords" content="${escapeAttr(keywords.join(', '))}">`] : []),
    ...Object.entries(properties).flatMap(([name, value]) => (value ? [`  <meta name="${name}" content="${escapeAttr(value)}">`] : [])),
    '  <meta name="generator" content="notwik">',
    '</head>',
    '<body>',
    `<h1>${escapeText(title)}</h1>`,
    '<p></p>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
