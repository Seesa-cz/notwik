// Fulltext and tag search over indexed notes (D6): every word must match; title and tags outrank the body.

export type TagMode = 'or' | 'and';

export interface IndexedNote {
  path: string;
  title: string;
}

export interface SearchDocument extends IndexedNote {
  tags: string[];
  /** Body text without markup. */
  text: string;
}

export interface SearchHit extends IndexedNote {
  tags: string[];
  /** Body text around the first match, or the start of the note. */
  snippet: string;
}

const SNIPPET_BEFORE = 30;
const SNIPPET_LENGTH = 100;
const CS_COLLATOR = new Intl.Collator('cs');
const foldCharCache = new Map<number, string>();

/** Lower case without diacritics, one character for one, so positions stay valid in the original. */
export function fold(s: string): string {
  // Fast path: already lowercase ASCII needs no allocation.
  let i = 0;
  for (; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 128 || (c >= 65 && c <= 90)) break;
  }
  if (i === s.length) return s;
  let out = s.slice(0, i);
  for (; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 128) {
      out += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : s[i];
    } else {
      let f = foldCharCache.get(c);
      if (f === undefined) {
        f = s[i].normalize('NFD')[0].toLowerCase()[0];
        foldCharCache.set(c, f);
      }
      out += f;
    }
  }
  return out;
}

const BLOCKS = new Set(['address', 'article', 'blockquote', 'br', 'caption', 'dd', 'details', 'div', 'dt', 'figure', 'h1', 'h2', 'h3',
  'h4', 'h5', 'h6', 'hr', 'li', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'td', 'th', 'tr', 'ul', 'text']);

/** Readable text of a note body; block boundaries separate words, inline formatting does not. */
export function bodyText(body: string): string {
  const template = document.createElement('template');
  template.innerHTML = body;
  let out = '';
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        out += child.textContent;
      } else if (child.nodeType === 1) {
        const name = (child as Element).localName;
        if (name === 'style' || name === 'script') continue;
        const block = BLOCKS.has(name);
        if (block) out += ' ';
        walk(child);
        if (block) out += ' ';
      }
    }
  };
  walk(template.content);
  return out.normalize('NFC').replace(/\s+/g, ' ').trim();
}

const words = (query: string): string[] => fold(query.normalize('NFC')).split(/\s+/).filter(Boolean);

interface Folded { title: string; path: string; tags: string[]; text: string }

/**
 * Folded fields per document. The index keeps an unchanged note as the same object, so a note is folded once
 * and not on every query; a re-read note is a new object and is folded again.
 */
const foldedDocs = new WeakMap<SearchDocument, Folded>();

function folded(doc: SearchDocument): Folded {
  let f = foldedDocs.get(doc);
  if (!f) {
    f = { title: fold(doc.title), path: fold(doc.path), tags: doc.tags.map(fold), text: fold(doc.text) };
    foldedDocs.set(doc, f);
  }
  return f;
}

function hasWordPrefix(text: string, word: string, from: number): boolean {
  for (let i = from; i >= 0; i = text.indexOf(word, i + 1)) {
    if (i === 0 || text.charCodeAt(i - 1) === 32) return true;
  }
  return false;
}

function countOccurrences(haystack: string, needle: string, max: number): { count: number; first: number } {
  const first = haystack.indexOf(needle);
  if (first < 0) return { count: 0, first: -1 };
  let count = 1;
  for (let i = haystack.indexOf(needle, first + needle.length); i >= 0 && count < max; i = haystack.indexOf(needle, i + needle.length)) count++;
  return { count, first };
}

/** Notes matching `tags` ('or' = any tag, 'and' = all tags) and containing every word of the query, best first. */
export function search(documents: Iterable<SearchDocument>, query: string, tags: string[] = [], limit = 100, tagMode: TagMode = 'or'): SearchHit[] {
  const wanted = words(query);
  const wantedTags = tags.map(fold);
  const hits: (SearchHit & { score: number })[] = [];
  for (const doc of documents) {
    const { title, path, tags: docTags, text } = folded(doc);
    if (wantedTags.length) {
      const match = tagMode === 'and' ? wantedTags.every((t) => docTags.includes(t)) : wantedTags.some((t) => docTags.includes(t));
      if (!match) continue;
    }
    let score = 0;
    let first = -1;
    let all = true;
    for (const word of wanted) {
      const titleAt = title.indexOf(word);
      const bodyMatch = countOccurrences(text, word, 5);
      const points =
        (titleAt >= 0 ? 20 : 0) + (titleAt >= 0 && hasWordPrefix(title, word, titleAt) ? 10 : 0)
        + (docTags.some((t) => t.includes(word)) ? 15 : 0) + (path.includes(word) ? 3 : 0) + bodyMatch.count;
      if (!points) {
        all = false;
        break;
      }
      score += points;
      if (bodyMatch.first >= 0 && (first < 0 || bodyMatch.first < first)) first = bodyMatch.first;
    }
    if (!all) continue;
    const start = Math.max(0, first - SNIPPET_BEFORE);
    const snippet = (start ? '…' : '') + doc.text.slice(start, start + SNIPPET_LENGTH) + (start + SNIPPET_LENGTH < doc.text.length ? '…' : '');
    hits.push({ path: doc.path, title: doc.title, tags: doc.tags, snippet, score });
  }
  return hits
    .sort((a, b) => b.score - a.score || CS_COLLATOR.compare(a.title, b.title))
    .slice(0, limit)
    .map(({ score: _score, ...hit }) => hit);
}

/** Notes whose title or path contain every word of the query (case and diacritics ignored). */
export function searchNotes(notes: IndexedNote[], query: string, limit = 20): IndexedNote[] {
  const wanted = words(query);
  return notes
    .filter((n) => {
      if (!wanted.length) return true;
      const hay = fold(`${n.title} ${n.path}`);
      return wanted.every((w) => hay.includes(w));
    })
    .sort((a, b) => CS_COLLATOR.compare(a.title, b.title))
    .slice(0, limit);
}
