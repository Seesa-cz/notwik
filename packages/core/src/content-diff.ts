// Content diff of two note versions (T127, D61): compares rendered structure, text, inline/block formatting and properties rather than HTML source.
import { languageTagFromClass, normalizeCodeLanguage, type CodeLanguageId } from './code-highlight';
import type { NoteProperties } from './meta';
import { canonical } from './normalize';
import { blockAliases, paletteNames, type PaletteName } from './palette';

export interface NoteSnapshot {
  title: string;
  tags: string[];
  properties: NoteProperties;
  body: string;
}

export type PropertyDiffField = 'title' | 'author' | 'status' | 'tags';

export interface PropertyDiff {
  field: PropertyDiffField;
  disk: string;
  local: string;
}

export type CalloutKind = keyof typeof blockAliases;

export type BlockKind =
  | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
  | 'p' | 'blockquote' | 'callout'
  | 'ul-item' | 'ol-item' | 'check-item'
  | 'code' | 'table' | 'hr' | 'svg';

export type FormatChangeKind =
  | 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'sub' | 'sup'
  | 'link' | 'color' | 'bg'
  | 'block' | 'callout' | 'checkbox' | 'language';

export interface InlineMarks {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  code?: true;
  sub?: true;
  sup?: true;
  link?: string;
  color?: PaletteName;
  bg?: PaletteName;
}

export interface InlineToken {
  kind: 'text' | 'space' | 'br' | 'img' | 'svg';
  text: string;
  marks: InlineMarks;
  markKey: string;
  img?: { src: string; alt: string };
  svgKey?: string;
}

export interface DiffSpan {
  status: 'same' | 'added' | 'removed' | 'formatted';
  token: InlineToken;
  formatChanges?: FormatChangeKind[];
}

export interface CodeLineDiff {
  status: 'same' | 'added' | 'removed';
  text: string;
}

export interface TableCellView {
  header: boolean;
  colspan: number;
  rowspan: number;
  color?: PaletteName;
  bg?: PaletteName;
  spans: DiffSpan[];
  changed: boolean;
  formatChanges: FormatChangeKind[];
}

export interface TableRowDiff {
  status: 'same' | 'added' | 'removed' | 'modified';
  diskCells: TableCellView[];
  localCells: TableCellView[];
}

export interface BlockView {
  kind: BlockKind;
  depth?: number;
  checked?: boolean;
  callout?: CalloutKind;
  color?: PaletteName;
  bg?: PaletteName;
  codeLanguage?: CodeLanguageId;
  spans?: DiffSpan[];
  codeLines?: CodeLineDiff[];
  svgText?: string;
}

export interface BlockDiff {
  status: 'same' | 'added' | 'removed' | 'modified';
  disk: BlockView | null;
  local: BlockView | null;
  tableRows?: TableRowDiff[];
  formatChanges: FormatChangeKind[];
}

export interface NoteContentDiff {
  properties: PropertyDiff[];
  blocks: BlockDiff[];
  changedCount: number;
  identical: boolean;
}

const PALETTE_SET = new Set<string>(paletteNames);
const CALLOUT_SET = new Set<string>(Object.keys(blockAliases));
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const CONTAINER_TAGS = new Set(['div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'details', 'figure']);
const MAX_DP_CELLS = 40_000;

interface ParsedCell {
  header: boolean;
  colspan: number;
  rowspan: number;
  color?: PaletteName;
  bg?: PaletteName;
  tokens: InlineToken[];
  key: string;
}

interface ParsedBlock {
  kind: BlockKind;
  depth?: number;
  checked?: boolean;
  callout?: CalloutKind;
  color?: PaletteName;
  bg?: PaletteName;
  codeLanguage?: CodeLanguageId;
  codeText?: string;
  tokens?: InlineToken[];
  rows?: ParsedCell[][];
  svgKey?: string;
  svgText?: string;
  plainWords: string[];
  key: string;
}

function readPaletteClasses(el: Element): { color?: PaletteName; bg?: PaletteName; callout?: CalloutKind } {
  let color: PaletteName | undefined;
  let bg: PaletteName | undefined;
  let callout: CalloutKind | undefined;
  for (const cls of Array.from(el.classList)) {
    if (CALLOUT_SET.has(cls)) callout = cls as CalloutKind;
    else if (cls.startsWith('nw-bg-')) {
      const name = cls.slice(6);
      if (PALETTE_SET.has(name)) bg = name as PaletteName;
    } else if (cls.startsWith('nw-')) {
      const name = cls.slice(3);
      if (PALETTE_SET.has(name)) color = name as PaletteName;
    }
  }
  return { color, bg, callout };
}

function serializeMarks(m: InlineMarks): string {
  const parts: string[] = [];
  if (m.bold) parts.push('b');
  if (m.italic) parts.push('i');
  if (m.underline) parts.push('u');
  if (m.strike) parts.push('s');
  if (m.code) parts.push('c');
  if (m.sub) parts.push('sub');
  if (m.sup) parts.push('sup');
  if (m.link !== undefined) parts.push(`a:${m.link}`);
  if (m.color) parts.push(`fg:${m.color}`);
  if (m.bg) parts.push(`bg:${m.bg}`);
  return parts.join('|');
}

function diffInlineMarks(a: InlineMarks, b: InlineMarks): FormatChangeKind[] {
  const out: FormatChangeKind[] = [];
  if (a.bold !== b.bold) out.push('bold');
  if (a.italic !== b.italic) out.push('italic');
  if (a.underline !== b.underline) out.push('underline');
  if (a.strike !== b.strike) out.push('strike');
  if (a.code !== b.code) out.push('code');
  if (a.sub !== b.sub) out.push('sub');
  if (a.sup !== b.sup) out.push('sup');
  if (a.link !== b.link) out.push('link');
  if (a.color !== b.color) out.push('color');
  if (a.bg !== b.bg) out.push('bg');
  return out;
}

function extendMarks(base: InlineMarks, el: Element): InlineMarks {
  const next: InlineMarks = { ...base };
  const tag = el.localName;
  if (tag === 'b' || tag === 'strong') next.bold = true;
  else if (tag === 'i' || tag === 'em') next.italic = true;
  else if (tag === 'u' || tag === 'ins') next.underline = true;
  else if (tag === 's' || tag === 'del' || tag === 'strike') next.strike = true;
  else if (tag === 'code') next.code = true;
  else if (tag === 'sub') next.sub = true;
  else if (tag === 'sup') next.sup = true;
  else if (tag === 'a' && el.hasAttribute('href')) next.link = el.getAttribute('href') ?? '';
  const { color, bg } = readPaletteClasses(el);
  if (color) next.color = color;
  if (bg) next.bg = bg;
  return next;
}

function normalizeInlineTokens(raw: InlineToken[]): InlineToken[] {
  const out: InlineToken[] = [];
  for (const tok of raw) {
    if (tok.kind === 'space') {
      // Collapse consecutive spaces and drop leading space right after start or <br>.
      const prev = out[out.length - 1];
      if (!prev || prev.kind === 'br') continue;
      if (prev.kind === 'space') continue;
      out.push(tok);
    } else {
      out.push(tok);
    }
  }
  while (out.length && (out[out.length - 1].kind === 'space' || out[out.length - 1].kind === 'br')) {
    out.pop();
  }
  return out;
}

function collectInline(node: Node, marks: InlineMarks, out: InlineToken[]): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const cleaned = (child as Text).data.replace(/\u200b/g, '').replace(/[\s\u00a0]+/g, ' ');
      if (!cleaned) continue;
      const markKey = serializeMarks(marks);
      for (const piece of cleaned.match(/\S+|\s+/g) ?? []) {
        if (piece === ' ') out.push({ kind: 'space', text: ' ', marks, markKey });
        else out.push({ kind: 'text', text: piece, marks, markKey });
      }
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (el.hasAttribute('data-mce-bogus')) continue;
    const tag = el.localName;
    if (tag === 'ul' || tag === 'ol' || tag === 'input') continue;
    if (tag === 'br') {
      const markKey = serializeMarks(marks);
      out.push({ kind: 'br', text: '\n', marks, markKey });
      continue;
    }
    if (tag === 'img') {
      const src = el.getAttribute('src') ?? '';
      const alt = el.getAttribute('alt') ?? '';
      const label = alt || src.split('/').pop() || 'image';
      const markKey = serializeMarks(marks);
      out.push({ kind: 'img', text: `[${label}]`, marks, markKey, img: { src, alt } });
      continue;
    }
    if (tag === 'svg') {
      const svgKey = canonical(el.outerHTML).join('\n');
      const label = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      const markKey = serializeMarks(marks);
      out.push({ kind: 'svg', text: label ? `[SVG: ${label}]` : '[SVG]', marks, markKey, svgKey });
      continue;
    }
    collectInline(el, extendMarks(marks, el), out);
  }
}

function extractInline(root: Node, initialMarks: InlineMarks = {}): InlineToken[] {
  const raw: InlineToken[] = [];
  collectInline(root, initialMarks, raw);
  return normalizeInlineTokens(raw);
}

function tokensPlainWords(tokens: InlineToken[]): string[] {
  return tokens.filter((t) => t.kind !== 'space' && t.kind !== 'br').map((t) => tokenIdentity(t));
}

function tokenIdentity(t: InlineToken): string {
  if (t.kind === 'img') return `\0img:${t.img?.src ?? ''}:${t.img?.alt ?? ''}`;
  if (t.kind === 'svg') return `\0svg:${t.svgKey ?? ''}`;
  if (t.kind === 'br') return '\0br';
  if (t.kind === 'space') return ' ';
  return t.text;
}

function tokenFullKey(t: InlineToken): string {
  return `${tokenIdentity(t)}\x1f${t.markKey}`;
}

function tokensKey(tokens: InlineToken[]): string {
  return tokens.map(tokenFullKey).join('\x1e');
}

function makeTextBlock(
  kind: BlockKind,
  el: Element | null,
  tokens: InlineToken[],
  extra: { depth?: number; checked?: boolean; callout?: CalloutKind } = {},
): ParsedBlock | null {
  if (tokens.length === 0 && kind !== 'check-item') return null;
  const classes = el ? readPaletteClasses(el) : {};
  const callout = extra.callout ?? classes.callout;
  const effectiveKind: BlockKind = callout && (kind === 'p' || kind === 'blockquote' || kind === 'callout') ? 'callout' : kind;
  const color = callout ? undefined : classes.color;
  const bg = callout ? undefined : classes.bg;
  const key = [
    effectiveKind,
    extra.depth ?? '',
    extra.checked ?? '',
    callout ?? '',
    color ?? '',
    bg ?? '',
    tokensKey(tokens),
  ].join('\x1d');
  return {
    kind: effectiveKind,
    depth: extra.depth,
    checked: extra.checked,
    callout,
    color,
    bg,
    tokens,
    plainWords: tokensPlainWords(tokens),
    key,
  };
}

function parseList(listEl: Element, depth: number, out: ParsedBlock[]): void {
  const ordered = listEl.localName === 'ol';
  for (const child of Array.from(listEl.children)) {
    if (child.localName !== 'li') continue;
    const checkbox = Array.from(child.children).find((c) => c.localName === 'input' && (c.getAttribute('type') ?? '').toLowerCase() === 'checkbox')
      ?? child.querySelector(':scope > p > input[type="checkbox"], :scope > label > input[type="checkbox"]');
    const checked = checkbox ? (checkbox.hasAttribute('checked') || (checkbox as HTMLInputElement).checked) : undefined;
    const kind: BlockKind = checkbox ? 'check-item' : ordered ? 'ol-item' : 'ul-item';
    const tokens = extractInline(child);
    const block = makeTextBlock(kind, child, tokens, { depth, checked });
    if (block) out.push(block);
    for (const sub of Array.from(child.children)) {
      if (sub.localName === 'ul' || sub.localName === 'ol') parseList(sub, depth + 1, out);
    }
  }
}

function parseTable(tableEl: Element): ParsedBlock | null {
  const trList: Element[] = [];
  for (const child of Array.from(tableEl.children)) {
    if (child.localName === 'tr') trList.push(child);
    else if (child.localName === 'thead' || child.localName === 'tbody' || child.localName === 'tfoot') {
      for (const row of Array.from(child.children)) if (row.localName === 'tr') trList.push(row);
    }
  }
  if (!trList.length) return null;
  const rows: ParsedCell[][] = [];
  const words: string[] = [];
  for (const tr of trList) {
    const rowBg = readPaletteClasses(tr);
    const cells: ParsedCell[] = [];
    for (const cell of Array.from(tr.children)) {
      if (cell.localName !== 'td' && cell.localName !== 'th') continue;
      const header = cell.localName === 'th';
      const colspan = Math.max(1, Number.parseInt(cell.getAttribute('colspan') ?? '1', 10) || 1);
      const rowspan = Math.max(1, Number.parseInt(cell.getAttribute('rowspan') ?? '1', 10) || 1);
      const cls = readPaletteClasses(cell);
      const color = cls.color ?? rowBg.color;
      const bg = cls.bg ?? rowBg.bg;
      const tokens = extractInline(cell);
      words.push(...tokensPlainWords(tokens));
      const key = `${header ? 'th' : 'td'}:${colspan}x${rowspan}:${color ?? ''}:${bg ?? ''}:${tokensKey(tokens)}`;
      cells.push({ header, colspan, rowspan, color, bg, tokens, key });
    }
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return null;
  const key = `table\x1d${rows.map((r) => r.map((c) => c.key).join('\x1c')).join('\x1b')}`;
  return { kind: 'table', rows, plainWords: words, key };
}

function parseCodeBlock(preEl: Element): ParsedBlock {
  const codeEl = Array.from(preEl.children).find((c) => c.localName === 'code') ?? null;
  const rawTag = languageTagFromClass(codeEl?.getAttribute('class') ?? '') || languageTagFromClass(preEl.getAttribute('class') ?? '');
  const codeLanguage = normalizeCodeLanguage(rawTag) ?? 'plaintext';
  let text = (codeEl ?? preEl).textContent ?? '';
  text = text.replace(/\u200b/g, '').replace(/\r\n?/g, '\n').replace(/^\n/, '').replace(/\n$/, '');
  const words = text.match(/\S+/g) ?? [];
  return {
    kind: 'code',
    codeLanguage,
    codeText: text,
    plainWords: words,
    key: `code\x1d${codeLanguage}\x1d${text}`,
  };
}

function parseContainer(parent: Node, out: ParsedBlock[]): void {
  let inlineRun: Node[] = [];
  const flushInline = () => {
    if (!inlineRun.length) return;
    const frag = document.createDocumentFragment();
    for (const n of inlineRun) frag.appendChild(n.cloneNode(true));
    inlineRun = [];
    const tokens = extractInline(frag);
    const block = makeTextBlock('p', null, tokens);
    if (block) out.push(block);
  };

  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if ((child as Text).data.replace(/[\s\u200b]+/g, '') !== '') inlineRun.push(child);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (el.hasAttribute('data-mce-bogus') || el.localName === 'style' || el.localName === 'script') continue;
    const tag = el.localName;

    if (HEADING_TAGS.has(tag)) {
      flushInline();
      const block = makeTextBlock(tag as BlockKind, el, extractInline(el));
      if (block) out.push(block);
    } else if (tag === 'p' || tag === 'summary' || tag === 'figcaption') {
      flushInline();
      const block = makeTextBlock('p', el, extractInline(el));
      if (block) out.push(block);
    } else if (tag === 'blockquote') {
      flushInline();
      const cls = readPaletteClasses(el);
      const hasChildBlocks = Array.from(el.children).some((c) => HEADING_TAGS.has(c.localName) || c.localName === 'p' || c.localName === 'ul' || c.localName === 'ol' || c.localName === 'pre' || c.localName === 'table');
      if (!cls.callout && hasChildBlocks) {
        const inner: ParsedBlock[] = [];
        parseContainer(el, inner);
        for (const b of inner) {
          if (b.kind === 'p') {
            b.kind = 'blockquote';
            b.key = `blockquote\x1d${b.key}`;
          }
          out.push(b);
        }
      } else {
        const block = makeTextBlock(cls.callout ? 'callout' : 'blockquote', el, extractInline(el), { callout: cls.callout });
        if (block) out.push(block);
      }
    } else if (tag === 'ul' || tag === 'ol') {
      flushInline();
      parseList(el, 0, out);
    } else if (tag === 'pre') {
      flushInline();
      out.push(parseCodeBlock(el));
    } else if (tag === 'table') {
      flushInline();
      const table = parseTable(el);
      if (table) out.push(table);
    } else if (tag === 'hr') {
      flushInline();
      out.push({ kind: 'hr', plainWords: ['---'], key: 'hr' });
    } else if (tag === 'svg') {
      flushInline();
      const svgKey = canonical(el.outerHTML).join('\n');
      const label = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      out.push({ kind: 'svg', svgKey, svgText: label || 'SVG', plainWords: [svgKey], key: `svg\x1d${svgKey}` });
    } else if (CONTAINER_TAGS.has(tag)) {
      flushInline();
      const cls = readPaletteClasses(el);
      const hasNestedBlocks = Array.from(el.children).some((c) => HEADING_TAGS.has(c.localName) || c.localName === 'ul' || c.localName === 'ol' || c.localName === 'pre' || c.localName === 'table' || CONTAINER_TAGS.has(c.localName));
      if (cls.callout && !hasNestedBlocks) {
        const block = makeTextBlock('callout', el, extractInline(el), { callout: cls.callout });
        if (block) out.push(block);
      } else {
        parseContainer(el, out);
      }
    } else {
      inlineRun.push(el);
    }
  }
  flushInline();
}

function parseBlocks(html: string): ParsedBlock[] {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const out: ParsedBlock[] = [];
  parseContainer(tpl.content, out);
  return out;
}

/** Generic LCS index pairs `(i, j)` with prefix/suffix trimming and an O(N*M) matrix cap. */
function lcsPairs<T>(a: T[], b: T[], equal: (x: T, y: T) => boolean): [number, number][] {
  let start = 0;
  let endA = a.length;
  let endB = b.length;
  while (start < endA && start < endB && equal(a[start], b[start])) start++;
  while (endA > start && endB > start && equal(a[endA - 1], b[endB - 1])) { endA--; endB--; }
  const pairs: [number, number][] = [];
  for (let k = 0; k < start; k++) pairs.push([k, k]);

  const n = endA - start;
  const m = endB - start;
  if (n > 0 && m > 0) {
    if (n * m <= MAX_DP_CELLS) {
      const dp = new Int32Array((n + 1) * (m + 1));
      const stride = m + 1;
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          dp[i * stride + j] = equal(a[start + i], b[start + j])
            ? dp[(i + 1) * stride + j + 1] + 1
            : Math.max(dp[(i + 1) * stride + j], dp[i * stride + j + 1]);
        }
      }
      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (equal(a[start + i], b[start + j])) {
          pairs.push([start + i, start + j]);
          i++;
          j++;
        } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
          i++;
        } else {
          j++;
        }
      }
    } else {
      // Fallback greedy anchor matching for unusually large sequences.
      let j = 0;
      for (let i = 0; i < n && j < m; i++) {
        const hit = b.slice(start + j, endB).findIndex((item) => equal(a[start + i], item));
        if (hit >= 0 && hit < 16) {
          pairs.push([start + i, start + j + hit]);
          j += hit + 1;
        }
      }
    }
  }

  const tail = a.length - endA;
  for (let k = 0; k < tail; k++) pairs.push([endA + k, endB + k]);
  return pairs;
}

function wordSimilarity(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 1;
  if (!a.length || !b.length) return 0;
  const counts = new Map<string, number>();
  for (const w of a) counts.set(w, (counts.get(w) ?? 0) + 1);
  let shared = 0;
  for (const w of b) {
    const c = counts.get(w) ?? 0;
    if (c > 0) {
      shared++;
      counts.set(w, c - 1);
    }
  }
  return (2 * shared) / (a.length + b.length);
}

function blockSimilarity(a: ParsedBlock, b: ParsedBlock): number {
  if (a.kind === 'hr' || b.kind === 'hr') return a.kind === b.kind ? 1 : 0;
  if (a.kind === 'svg' || b.kind === 'svg') return a.kind === 'svg' && b.kind === 'svg' ? 0.5 : 0;
  if (a.kind === 'table' || b.kind === 'table') {
    if (a.kind !== 'table' || b.kind !== 'table') return 0;
    return Math.max(0.35, wordSimilarity(a.plainWords, b.plainWords));
  }
  if (a.kind === 'code' || b.kind === 'code') {
    if (a.kind !== 'code' || b.kind !== 'code') return 0;
    const sim = wordSimilarity(a.plainWords, b.plainWords);
    return a.codeLanguage === b.codeLanguage ? Math.max(0.35, sim) : sim;
  }
  const sim = wordSimilarity(a.plainWords, b.plainWords);
  // Identical or near-identical text whose block type changed (e.g. <p> -> <h2>, bullet -> checklist) must pair!
  if (sim >= 0.45) return sim;
  if (a.kind === b.kind) return Math.max(0.05, sim);
  return 0;
}

function diffInlineTokens(diskTokens: InlineToken[], localTokens: InlineToken[]): {
  diskSpans: DiffSpan[];
  localSpans: DiffSpan[];
  changed: boolean;
  formatChanges: FormatChangeKind[];
} {
  // Compare non-space tokens by text/atom identity; re-attach separating spaces neatly when rendering.
  const diskWords = diskTokens.filter((t) => t.kind !== 'space');
  const localWords = localTokens.filter((t) => t.kind !== 'space');
  const matches = lcsPairs(diskWords, localWords, (a, b) => tokenIdentity(a) === tokenIdentity(b));

  const diskStatus = new Array<{ status: DiffSpan['status']; fmt?: FormatChangeKind[] }>(diskWords.length).fill({ status: 'removed' });
  const localStatus = new Array<{ status: DiffSpan['status']; fmt?: FormatChangeKind[] }>(localWords.length).fill({ status: 'added' });
  const formatSet = new Set<FormatChangeKind>();
  let changed = diskWords.length !== localWords.length || matches.length !== diskWords.length;

  for (const [di, li] of matches) {
    const dw = diskWords[di];
    const lw = localWords[li];
    if (dw.markKey === lw.markKey) {
      diskStatus[di] = { status: 'same' };
      localStatus[li] = { status: 'same' };
    } else {
      changed = true;
      const fmt = diffInlineMarks(dw.marks, lw.marks);
      for (const f of fmt) formatSet.add(f);
      diskStatus[di] = { status: 'formatted', fmt };
      localStatus[li] = { status: 'formatted', fmt };
    }
  }

  const buildSide = (tokens: InlineToken[], statuses: { status: DiffSpan['status']; fmt?: FormatChangeKind[] }[]): DiffSpan[] => {
    const out: DiffSpan[] = [];
    let wi = 0;
    for (const tok of tokens) {
      if (tok.kind === 'space') {
        out.push({ status: 'same', token: tok });
      } else {
        const st = statuses[wi++];
        out.push({ status: st.status, token: tok, ...(st.fmt?.length ? { formatChanges: st.fmt } : {}) });
      }
    }
    return out;
  };

  return {
    diskSpans: buildSide(diskTokens, diskStatus),
    localSpans: buildSide(localTokens, localStatus),
    changed,
    formatChanges: [...formatSet],
  };
}

function allSpansAs(tokens: InlineToken[], status: 'same' | 'added' | 'removed'): DiffSpan[] {
  return tokens.map((token) => ({ status: token.kind === 'space' ? 'same' : status, token }));
}

function toSingleView(block: ParsedBlock, status: 'same' | 'added' | 'removed'): BlockView {
  if (block.kind === 'code') {
    const lines = block.codeText ? block.codeText.split('\n') : [''];
    return {
      kind: 'code',
      codeLanguage: block.codeLanguage,
      codeLines: lines.map((text) => ({ status, text })),
    };
  }
  if (block.kind === 'svg') {
    return { kind: 'svg', svgText: block.svgText };
  }
  if (block.kind === 'hr' || block.kind === 'table') {
    return { kind: block.kind };
  }
  return {
    kind: block.kind,
    depth: block.depth,
    checked: block.checked,
    callout: block.callout,
    color: block.color,
    bg: block.bg,
    spans: allSpansAs(block.tokens ?? [], status),
  };
}

function singleTableRows(rows: ParsedCell[][], status: 'added' | 'removed'): TableRowDiff[] {
  return rows.map((row) => {
    const views: TableCellView[] = row.map((c) => ({
      header: c.header,
      colspan: c.colspan,
      rowspan: c.rowspan,
      color: c.color,
      bg: c.bg,
      spans: allSpansAs(c.tokens, status),
      changed: true,
      formatChanges: [],
    }));
    return status === 'removed'
      ? { status: 'removed', diskCells: views, localCells: [] }
      : { status: 'added', diskCells: [], localCells: views };
  });
}

function diffTablePair(disk: ParsedBlock, local: ParsedBlock): { rows: TableRowDiff[]; formatChanges: FormatChangeKind[]; changed: boolean } {
  const diskRows = disk.rows ?? [];
  const localRows = local.rows ?? [];
  const rowKey = (r: ParsedCell[]) => r.map((c) => c.key).join('\x1c');
  const exact = lcsPairs(diskRows, localRows, (a, b) => rowKey(a) === rowKey(b));

  const out: TableRowDiff[] = [];
  const fmtSet = new Set<FormatChangeKind>();
  let changed = false;

  const pairRow = (dr: ParsedCell[], lr: ParsedCell[]): TableRowDiff => {
    const count = Math.max(dr.length, lr.length);
    const diskCells: TableCellView[] = [];
    const localCells: TableCellView[] = [];
    let rowChanged = dr.length !== lr.length;
    for (let k = 0; k < count; k++) {
      const dc = dr[k];
      const lc = lr[k];
      if (dc && lc) {
        const inline = diffInlineTokens(dc.tokens, lc.tokens);
        const cellFmt: FormatChangeKind[] = [...inline.formatChanges];
        if (dc.header !== lc.header || dc.colspan !== lc.colspan || dc.rowspan !== lc.rowspan) cellFmt.push('block');
        if (dc.color !== lc.color) cellFmt.push('color');
        if (dc.bg !== lc.bg) cellFmt.push('bg');
        for (const f of cellFmt) fmtSet.add(f);
        const cellChanged = inline.changed || cellFmt.length > 0;
        if (cellChanged) rowChanged = true;
        diskCells.push({ header: dc.header, colspan: dc.colspan, rowspan: dc.rowspan, color: dc.color, bg: dc.bg, spans: inline.diskSpans, changed: cellChanged, formatChanges: cellFmt });
        localCells.push({ header: lc.header, colspan: lc.colspan, rowspan: lc.rowspan, color: lc.color, bg: lc.bg, spans: inline.localSpans, changed: cellChanged, formatChanges: cellFmt });
      } else if (dc) {
        rowChanged = true;
        diskCells.push({ header: dc.header, colspan: dc.colspan, rowspan: dc.rowspan, color: dc.color, bg: dc.bg, spans: allSpansAs(dc.tokens, 'removed'), changed: true, formatChanges: [] });
      } else if (lc) {
        rowChanged = true;
        localCells.push({ header: lc.header, colspan: lc.colspan, rowspan: lc.rowspan, color: lc.color, bg: lc.bg, spans: allSpansAs(lc.tokens, 'added'), changed: true, formatChanges: [] });
      }
    }
    if (rowChanged) changed = true;
    return { status: rowChanged ? 'modified' : 'same', diskCells, localCells };
  };

  const emitGap = (dSlice: ParsedCell[][], lSlice: ParsedCell[][]) => {
    let i = 0;
    let j = 0;
    while (i < dSlice.length && j < lSlice.length) {
      const dWords = dSlice[i].flatMap((c) => tokensPlainWords(c.tokens));
      const lWords = lSlice[j].flatMap((c) => tokensPlainWords(c.tokens));
      if (dSlice[i].length === lSlice[j].length || wordSimilarity(dWords, lWords) >= 0.25) {
        out.push(pairRow(dSlice[i++], lSlice[j++]));
      } else if (dSlice.length - i >= lSlice.length - j) {
        changed = true;
        out.push(...singleTableRows([dSlice[i++]], 'removed'));
      } else {
        changed = true;
        out.push(...singleTableRows([lSlice[j++]], 'added'));
      }
    }
    if (i < dSlice.length) { changed = true; out.push(...singleTableRows(dSlice.slice(i), 'removed')); }
    if (j < lSlice.length) { changed = true; out.push(...singleTableRows(lSlice.slice(j), 'added')); }
  };

  let di = 0;
  let li = 0;
  for (const [mi, mj] of exact) {
    emitGap(diskRows.slice(di, mi), localRows.slice(li, mj));
    const sameRow = diskRows[mi];
    const cells: TableCellView[] = sameRow.map((c) => ({
      header: c.header, colspan: c.colspan, rowspan: c.rowspan, color: c.color, bg: c.bg,
      spans: allSpansAs(c.tokens, 'same'), changed: false, formatChanges: [],
    }));
    out.push({ status: 'same', diskCells: cells, localCells: cells });
    di = mi + 1;
    li = mj + 1;
  }
  emitGap(diskRows.slice(di), localRows.slice(li));

  return { rows: out, formatChanges: [...fmtSet], changed };
}

function diffBlockPair(disk: ParsedBlock, local: ParsedBlock): BlockDiff {
  if (disk.key === local.key) {
    if (disk.kind === 'table') {
      const table = diffTablePair(disk, local);
      return { status: 'same', disk: { kind: 'table' }, local: { kind: 'table' }, tableRows: table.rows, formatChanges: [] };
    }
    const view = toSingleView(disk, 'same');
    return { status: 'same', disk: view, local: view, formatChanges: [] };
  }

  if (disk.kind === 'table' && local.kind === 'table') {
    const table = diffTablePair(disk, local);
    return {
      status: table.changed ? 'modified' : 'same',
      disk: { kind: 'table' },
      local: { kind: 'table' },
      tableRows: table.rows,
      formatChanges: table.formatChanges,
    };
  }

  if (disk.kind === 'code' && local.kind === 'code') {
    const dLines = disk.codeText ? disk.codeText.split('\n') : [''];
    const lLines = local.codeText ? local.codeText.split('\n') : [''];
    const matches = lcsPairs(dLines, lLines, (a, b) => a === b);
    const dMatched = new Set(matches.map(([i]) => i));
    const lMatched = new Set(matches.map(([, j]) => j));
    const formatChanges: FormatChangeKind[] = disk.codeLanguage !== local.codeLanguage ? ['language'] : [];
    const linesChanged = matches.length !== dLines.length || matches.length !== lLines.length;
    const status = linesChanged || formatChanges.length > 0 ? 'modified' : 'same';
    return {
      status,
      disk: {
        kind: 'code',
        codeLanguage: disk.codeLanguage,
        codeLines: dLines.map((text, idx) => ({ status: dMatched.has(idx) ? 'same' : 'removed', text })),
      },
      local: {
        kind: 'code',
        codeLanguage: local.codeLanguage,
        codeLines: lLines.map((text, idx) => ({ status: lMatched.has(idx) ? 'same' : 'added', text })),
      },
      formatChanges,
    };
  }

  if (disk.kind === 'svg' && local.kind === 'svg') {
    const same = disk.svgKey === local.svgKey;
    return {
      status: same ? 'same' : 'modified',
      disk: { kind: 'svg', svgText: disk.svgText },
      local: { kind: 'svg', svgText: local.svgText },
      formatChanges: [],
    };
  }

  const formatSet = new Set<FormatChangeKind>();
  if (disk.kind !== local.kind || (disk.depth ?? 0) !== (local.depth ?? 0)) formatSet.add('block');
  if (disk.callout !== local.callout) formatSet.add('callout');
  if (disk.checked !== local.checked) formatSet.add('checkbox');
  if (disk.color !== local.color) formatSet.add('color');
  if (disk.bg !== local.bg) formatSet.add('bg');

  const inline = diffInlineTokens(disk.tokens ?? [], local.tokens ?? []);
  for (const f of inline.formatChanges) formatSet.add(f);
  const formatChanges = [...formatSet];
  const changed = inline.changed || formatChanges.length > 0;

  return {
    status: changed ? 'modified' : 'same',
    disk: {
      kind: disk.kind,
      depth: disk.depth,
      checked: disk.checked,
      callout: disk.callout,
      color: disk.color,
      bg: disk.bg,
      spans: inline.diskSpans,
    },
    local: {
      kind: local.kind,
      depth: local.depth,
      checked: local.checked,
      callout: local.callout,
      color: local.color,
      bg: local.bg,
      spans: inline.localSpans,
    },
    formatChanges,
  };
}

function alignGap(diskGap: ParsedBlock[], localGap: ParsedBlock[], out: BlockDiff[]): void {
  const n = diskGap.length;
  const m = localGap.length;
  if (n === 0) {
    for (const b of localGap) {
      out.push({
        status: 'added',
        disk: null,
        local: toSingleView(b, 'added'),
        ...(b.kind === 'table' ? { tableRows: singleTableRows(b.rows ?? [], 'added') } : {}),
        formatChanges: [],
      });
    }
    return;
  }
  if (m === 0) {
    for (const b of diskGap) {
      out.push({
        status: 'removed',
        disk: toSingleView(b, 'removed'),
        local: null,
        ...(b.kind === 'table' ? { tableRows: singleTableRows(b.rows ?? [], 'removed') } : {}),
        formatChanges: [],
      });
    }
    return;
  }

  // Maximum-similarity monotone pairing via dynamic programming (or greedy when huge).
  if (n * m <= MAX_DP_CELLS) {
    const stride = m + 1;
    const dp = new Float64Array((n + 1) * stride);
    const sim = new Float64Array(n * m);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) sim[i * m + j] = blockSimilarity(diskGap[i], localGap[j]);
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        let best = Math.max(dp[(i + 1) * stride + j], dp[i * stride + j + 1]);
        const s = sim[i * m + j];
        if (s > 0) best = Math.max(best, s + dp[(i + 1) * stride + j + 1]);
        dp[i * stride + j] = best;
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      const s = sim[i * m + j];
      if (s > 0 && Math.abs(dp[i * stride + j] - (s + dp[(i + 1) * stride + j + 1])) < 1e-9) {
        out.push(diffBlockPair(diskGap[i++], localGap[j++]));
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
        const b = diskGap[i++];
        out.push({
          status: 'removed', disk: toSingleView(b, 'removed'), local: null,
          ...(b.kind === 'table' ? { tableRows: singleTableRows(b.rows ?? [], 'removed') } : {}), formatChanges: [],
        });
      } else {
        const b = localGap[j++];
        out.push({
          status: 'added', disk: null, local: toSingleView(b, 'added'),
          ...(b.kind === 'table' ? { tableRows: singleTableRows(b.rows ?? [], 'added') } : {}), formatChanges: [],
        });
      }
    }
    while (i < n) {
      const b = diskGap[i++];
      out.push({
        status: 'removed', disk: toSingleView(b, 'removed'), local: null,
        ...(b.kind === 'table' ? { tableRows: singleTableRows(b.rows ?? [], 'removed') } : {}), formatChanges: [],
      });
    }
    while (j < m) {
      const b = localGap[j++];
      out.push({
        status: 'added', disk: null, local: toSingleView(b, 'added'),
        ...(b.kind === 'table' ? { tableRows: singleTableRows(b.rows ?? [], 'added') } : {}), formatChanges: [],
      });
    }
    return;
  }

  const len = Math.max(n, m);
  for (let k = 0; k < len; k++) {
    const d = diskGap[k];
    const l = localGap[k];
    if (d && l && blockSimilarity(d, l) > 0) out.push(diffBlockPair(d, l));
    else {
      if (d) out.push({ status: 'removed', disk: toSingleView(d, 'removed'), local: null, ...(d.kind === 'table' ? { tableRows: singleTableRows(d.rows ?? [], 'removed') } : {}), formatChanges: [] });
      if (l) out.push({ status: 'added', disk: null, local: toSingleView(l, 'added'), ...(l.kind === 'table' ? { tableRows: singleTableRows(l.rows ?? [], 'added') } : {}), formatChanges: [] });
    }
  }
}

export function diffNoteProperties(disk: NoteSnapshot, local: NoteSnapshot): PropertyDiff[] {
  const out: PropertyDiff[] = [];
  if (disk.title.trim() !== local.title.trim()) out.push({ field: 'title', disk: disk.title.trim(), local: local.title.trim() });
  const dTags = disk.tags.join(', ');
  const lTags = local.tags.join(', ');
  if (dTags !== lTags) out.push({ field: 'tags', disk: dTags, local: lTags });
  if (disk.properties.status.trim() !== local.properties.status.trim()) {
    out.push({ field: 'status', disk: disk.properties.status.trim(), local: local.properties.status.trim() });
  }
  if (disk.properties.author.trim() !== local.properties.author.trim()) {
    out.push({ field: 'author', disk: disk.properties.author.trim(), local: local.properties.author.trim() });
  }
  return out;
}

/** Compares the rendered note content, formatting and user-editable properties of two note snapshots. */
export function diffNoteContent(disk: NoteSnapshot, local: NoteSnapshot): NoteContentDiff {
  const properties = diffNoteProperties(disk, local);
  const diskBlocks = parseBlocks(disk.body);
  const localBlocks = parseBlocks(local.body);
  const exact = lcsPairs(diskBlocks, localBlocks, (a, b) => a.key === b.key);

  const blocks: BlockDiff[] = [];
  let di = 0;
  let li = 0;
  for (const [mi, mj] of exact) {
    alignGap(diskBlocks.slice(di, mi), localBlocks.slice(li, mj), blocks);
    blocks.push(diffBlockPair(diskBlocks[mi], localBlocks[mj]));
    di = mi + 1;
    li = mj + 1;
  }
  alignGap(diskBlocks.slice(di), localBlocks.slice(li), blocks);

  const changedBlocks = blocks.filter((b) => b.status !== 'same').length;
  const changedCount = properties.length + changedBlocks;
  return {
    properties,
    blocks,
    changedCount,
    identical: changedCount === 0,
  };
}
