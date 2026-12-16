// Lightweight DOM-free HTML scanner for plain-text extraction (bodyText) and heading-aware chunking (chunkBody).
// Skips comments, <style> and <script>; emits text chunks (entity-decoded) and tag boundaries without building a DOM.
import { decodeEntities } from './meta';

// 1: comments, 2: raw-text style/script elements, 3/4: open/close tags (handling quoted attributes with '>').
const HTML_SCAN_RE =
  /<!--[\s\S]*?(?:-->|$)|<(style|script)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<(\/)?([a-z][a-z0-9:-]*)(?:\s+(?:"[^"]*"|'[^']*'|[^'">])*)?\s*\/?>/gi;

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
  let last = 0;
  HTML_SCAN_RE.lastIndex = 0;
  for (let m = HTML_SCAN_RE.exec(html); m; m = HTML_SCAN_RE.exec(html)) {
    if (m.index > last) onText(decodeEntities(html.slice(last, m.index)));
    last = m.index + m[0].length;
    if (m[3]) onTag(m[3].toLowerCase(), Boolean(m[2]));
  }
  if (last < html.length) onText(decodeEntities(html.slice(last)));
}
