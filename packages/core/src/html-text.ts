// Lightweight DOM-free HTML scanner for plain-text extraction (bodyText) and heading-aware chunking (chunkBody).
// Skips comments, <style> and <script>; emits text chunks (entity-decoded) and tag boundaries without building a DOM.
import { TagScanner } from './html-scan';
import { decodeEntities } from './meta';

const TAG_START = /<(\/?)([a-z][a-z0-9:-]*)(?=[\s>]|\/>)/iy;

export const BLOCK_TAGS = new Set([
  'address', 'article', 'blockquote', 'br', 'caption', 'dd', 'details', 'div', 'dt', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'li', 'ol', 'p', 'pre', 'section', 'summary',
  'table', 'td', 'th', 'tr', 'ul', 'text',
]);

export function scanHtml(
  html: string,
  onText: (text: string) => void,
  onTag: (name: string, closing: boolean) => void,
): void {
  const scanner = new TagScanner(html);
  let last = 0;
  const skip = (from: number, to: number) => {
    if (from > last) onText(decodeEntities(html.slice(last, from)));
    last = to;
  };
  for (let at = html.indexOf('<'); at >= 0; at = html.indexOf('<', Math.max(at + 1, last))) {
    if (html.startsWith('<!--', at)) {
      const end = scanner.commentEnd(at + 4);
      // An unclosed comment, <style> or <script> hides the rest of the note.
      skip(at, end < 0 ? html.length : end);
      continue;
    }
    TAG_START.lastIndex = at;
    const m = TAG_START.exec(html);
    const end = m ? scanner.tagEnd(TAG_START.lastIndex) : -1;
    if (!m || end < 0) continue; // A plain '<' in the text.
    const name = m[2].toLowerCase();
    if (!m[1] && (name === 'style' || name === 'script')) {
      const close = scanner.elementEnd(name, end);
      skip(at, close < 0 ? html.length : close);
      continue;
    }
    skip(at, end);
    onTag(name, m[1] !== '');
  }
  if (last < html.length) onText(decodeEntities(html.slice(last)));
}
