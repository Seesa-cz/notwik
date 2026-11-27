// Note metadata in <head>: <title> and <meta name="keywords"> tags (D6); edits touch only those elements.

export class NoteFormatError extends Error {}

const TITLE_RE = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i;
const META_RE = /<meta\b[^>]*>/gi;
const ATTR_RE = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const HEAD_CLOSE_RE = /<\/head\s*>/i;

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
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

function findKeywordsMeta(prefix: string): { index: number; tag: string; content?: Attr } | null {
  for (const m of prefix.matchAll(META_RE)) {
    const attrs = parseAttrs(m[0]);
    if (attrs.some((a) => a.name === 'name' && a.value.trim().toLowerCase() === 'keywords')) {
      return { index: m.index!, tag: m[0], content: attrs.find((a) => a.name === 'content') };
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

export function readTitle(prefix: string): string | null {
  const m = TITLE_RE.exec(prefix);
  return m ? decodeEntities(m[1]).trim() : null;
}

export function setTitle(prefix: string, title: string): string {
  const m = TITLE_RE.exec(prefix);
  if (!m) return insertBeforeHeadClose(prefix, `<title>${escapeText(title)}</title>`);
  const open = m[0].indexOf('>') + 1;
  const start = m.index + open;
  return prefix.slice(0, start) + escapeText(title) + prefix.slice(start + m[1].length);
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

export function readTags(prefix: string): string[] {
  const meta = findKeywordsMeta(prefix);
  return meta?.content ? parseTags(decodeEntities(meta.content.value)) : [];
}

/** Writes tags into <meta name="keywords">; inserts the element when missing and tags are non-empty. */
export function setTags(prefix: string, tags: string[]): string {
  const value = escapeAttr(parseTags(tags.join(',')).join(', '));
  const meta = findKeywordsMeta(prefix);
  if (!meta) {
    return value ? insertBeforeHeadClose(prefix, `<meta name="keywords" content="${value}">`) : prefix;
  }
  const tagStart = meta.index;
  if (meta.content) {
    const c = meta.content;
    const replacement = c.quote === "'" ? value.replace(/'/g, '&#39;') : c.quote ? value : `"${value}"`;
    return prefix.slice(0, tagStart + c.valueStart) + replacement + prefix.slice(tagStart + c.valueEnd);
  }
  const insertAt = tagStart + meta.tag.replace(/\s*\/?>$/, '').length;
  return `${prefix.slice(0, insertAt)} content="${value}"${prefix.slice(insertAt)}`;
}

/** New note document following spec T2 §2. */
export function newNoteDocument(title: string, tags: string[] = [], lang = 'cs'): string {
  const keywords = parseTags(tags.join(','));
  return [
    '<!DOCTYPE html>',
    `<html lang="${escapeAttr(lang)}">`,
    '<head>',
    '  <meta charset="utf-8">',
    `  <title>${escapeText(title)}</title>`,
    ...(keywords.length ? [`  <meta name="keywords" content="${escapeAttr(keywords.join(', '))}">`] : []),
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
