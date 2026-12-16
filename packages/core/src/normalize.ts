// DOM-normalized canonical form of an HTML fragment and a line diff, used to judge round-trip loss.

const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'colgroup', 'col', 'dd', 'details', 'div', 'dl', 'dt',
  'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav',
  'ol', 'p', 'pre', 'section', 'style', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);

const BOOLEAN_ATTRS = new Set(['checked', 'disabled', 'open', 'selected', 'hidden', 'readonly', 'multiple', 'reversed']);

function isBlock(n: Node | null): boolean {
  return !!n && n.nodeType === Node.ELEMENT_NODE && BLOCK.has((n as Element).localName);
}

function canonicalStyle(el: Element): string {
  const style = (el as HTMLElement).style;
  if (!style) return el.getAttribute('style') ?? '';
  const decls: string[] = [];
  for (let i = 0; i < style.length; i++) {
    const name = style[i];
    decls.push(`${name}: ${style.getPropertyValue(name)}`);
  }
  return decls.sort().join('; ');
}

function walk(parent: Node, depth: number, out: string[], inPre: boolean): void {
  const kids = Array.from(parent.childNodes);
  kids.forEach((child, i) => {
    const pad = '  '.repeat(depth);
    if (child.nodeType === Node.TEXT_NODE) {
      let s = (child as Text).data;
      if (!inPre) {
        s = s.replace(/\s+/g, ' ');
        const prev = kids[i - 1] ?? null;
        const next = kids[i + 1] ?? null;
        if (s.trim() === '' && (isBlock(prev) || isBlock(next) || !prev || !next || isBlock(parent))) return;
        if (!prev || isBlock(prev)) s = s.replace(/^ /, '');
        if (!next || isBlock(next)) s = s.replace(/ $/, '');
        if (s === '') return;
      }
      out.push(`${pad}${JSON.stringify(s)}`);
      return;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    const el = child as Element;
    const attrs = Array.from(el.attributes)
      .map((a) => [a.name, a.name === 'style' ? canonicalStyle(el) : BOOLEAN_ATTRS.has(a.name) ? '' : a.value] as const)
      .filter(([name, value]) => !(name === 'style' && value === ''))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => ` ${name}="${value}"`)
      .join('');
    out.push(`${pad}<${el.localName}${attrs}>`);
    const content = el.localName === 'template' ? (el as HTMLTemplateElement).content : el;
    if (el.localName === 'style') {
      out.push(`${pad}  ${JSON.stringify((el.textContent ?? '').replace(/\s+/g, ' ').trim())}`);
    } else {
      walk(content, depth + 1, out, inPre || el.localName === 'pre');
    }
  });
}

export function canonical(html: string): string[] {
  const t = document.createElement('template');
  t.innerHTML = html;
  const out: string[] = [];
  walk(t.content, 0, out, false);
  return out;
}

/** Line diff (LCS); returns only changed lines prefixed with '-' (only in a) or '+' (only in b). */
export function diffLines(a: string[], b: string[]): string[] {
  let start = 0;
  let endA = a.length;
  let endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const n = endA - start;
  const m = endB - start;
  if (n === 0 && m === 0) return [];
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[start + i] === b[start + j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[start + i] === b[start + j]) { i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push(`- ${a[start + i++]}`);
    else out.push(`+ ${b[start + j++]}`);
  }
  while (i < n) out.push(`- ${a[start + i++]}`);
  while (j < m) out.push(`+ ${b[start + j++]}`);
  return out;
}

export function diffHtml(a: string, b: string): string[] {
  return diffLines(canonical(a), canonical(b));
}

/** True when two HTML fragments have identical canonical DOM form, in O(N) time without building an LCS matrix. */
export function sameCanonicalHtml(a: string, b: string): boolean {
  if (a === b) return true;
  const ca = canonical(a);
  const cb = canonical(b);
  if (ca.length !== cb.length) return false;
  for (let i = 0; i < ca.length; i++) if (ca[i] !== cb[i]) return false;
  return true;
}
