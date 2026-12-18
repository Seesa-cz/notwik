// Code formatting tools for HugeRTE (T182):
// 1. Toolbar buttons for inline `<code>` and block `<pre><code class="language-...">` (no automatic backtick typing triggers).
// 2. Direct in-place editing inside `<pre>`: `\n` newlines on Enter (with auto-indent), 4-space Tab / Shift+Tab, plain-text paste, easy exit below.
// 3. Live theme-aware syntax highlighting via CSS Custom Highlight API (`CSS.highlights`) — zero DOM mutations inside note HTML.
// 4. Non-content floating corner bar (`[Language ▾] [Copy]`) mounted in `.tox-edit-area` outside the iframe document.
import {
  CODE_LANGUAGES, TOKEN_KINDS, codeLanguageLabel, languageTagFromClass, normalizeCodeLanguage, tokenizeCode,
  type CodeLanguageId, type CodeToken, type TokenKind,
} from '@notwik/core';
import type { Editor } from 'hugerte';

export interface CodeBlockLabels {
  inlineCode: string;
  codeBlock: string;
  language: string;
  plainText: string;
  copy: string;
  copied: string;
}

export const DEFAULT_CODE_LABELS: CodeBlockLabels = {
  inlineCode: 'Inline code',
  codeBlock: 'Code block',
  language: 'Code language',
  plainText: 'Plain text',
  copy: 'Copy',
  copied: 'Copied',
};

const INLINE_CODE_ICON = '<svg width="24" height="24" viewBox="0 0 24 24">'
  + '<rect x="2.5" y="5.5" width="19" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/>'
  + '<path d="M9.5 9.2 6.7 12l2.8 2.8M14.5 9.2l2.8 2.8-2.8 2.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'
  + '</svg>';

const COPY_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

const CHECK_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M20 6 9 17l-5-5"/></svg>';

const BAR_STYLE_ID = 'nw-code-bar-style';
// Selectors carry `.tox .tox-edit-area` so they beat HugeRTE's `.tox :not(svg):not(rect) { position: static; ... }` reset.
const BAR_CSS = `
.tox .tox-edit-area > .nw-code-bar {
  position: absolute;
  z-index: 5;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px 3px;
  border-radius: 5px;
  background-color: var(--nw-panel-background, #f7f8fa);
  border: 1px solid var(--nw-border, #d0d4d9);
  box-shadow: 0 1px 3px var(--nw-shadow, rgba(0, 0, 0, 0.14));
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-size: 11px;
  line-height: 1.2;
  color: var(--nw-text, #000);
  user-select: none;
}
.tox .tox-edit-area > .nw-code-bar[hidden],
.tox .tox-edit-area > .nw-code-bar [hidden] {
  display: none !important;
}
.tox .tox-edit-area .nw-code-lang {
  appearance: auto;
  box-sizing: border-box;
  height: 20px;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: 4px;
  background-color: transparent;
  color: var(--nw-text-subtle, #6b7480);
  font-family: inherit;
  font-size: 11px;
  line-height: 1.2;
  cursor: pointer;
}
.tox .tox-edit-area .nw-code-lang:hover,
.tox .tox-edit-area .nw-code-lang:focus-visible {
  background-color: var(--nw-hover, #dbe7f5);
  color: var(--nw-text, #000);
  outline: none;
}
.tox .tox-edit-area .nw-code-lang option {
  background-color: var(--nw-panel-background, #f7f8fa);
  color: var(--nw-text, #000);
}
.tox .tox-edit-area .nw-code-lang-badge {
  padding: 0 5px;
  color: var(--nw-text-subtle, #6b7480);
  font-size: 11px;
  font-weight: 500;
}
.tox .tox-edit-area .nw-code-copy {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 20px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 4px;
  background-color: transparent;
  color: var(--nw-text-subtle, #6b7480);
  cursor: pointer;
}
.tox .tox-edit-area .nw-code-copy:hover,
.tox .tox-edit-area .nw-code-copy:focus-visible {
  background-color: var(--nw-hover, #dbe7f5);
  color: var(--nw-text, #000);
  outline: none;
}
.tox .tox-edit-area .nw-code-copy.copied {
  color: var(--nw-palette-green, #207e37);
}
`;

function ensureBarStyle(): void {
  if (typeof document === 'undefined' || document.getElementById(BAR_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = BAR_STYLE_ID;
  style.textContent = BAR_CSS;
  document.head.append(style);
}

const isBogus = (node: Node): boolean =>
  node.nodeType === Node.ELEMENT_NODE && (node as Element).hasAttribute('data-mce-bogus');

const closestPre = (node: Node | null | undefined): HTMLPreElement | null => {
  const el = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
  return (el?.closest('pre') as HTMLPreElement | null) ?? null;
};

const selectedPre = (editor: Editor): HTMLPreElement | null =>
  editor.selection ? closestPre(editor.selection.getNode()) : null;

const codeRootOf = (pre: HTMLPreElement): HTMLElement =>
  pre.querySelector<HTMLElement>('code') ?? pre;

/** Raw language tag (`''` when none) from `pre > code` or `pre`. */
export function getBlockLanguageTag(pre: Element): string {
  const code = pre.querySelector('code');
  return (code ? languageTagFromClass(code.className) : '') || languageTagFromClass(pre.className);
}

function stripLanguageClasses(el: Element): void {
  const kept = [...el.classList].filter((c) => !/^lang(?:uage)?-[\w-]+$/i.test(c));
  if (kept.length) el.className = kept.join(' ');
  else el.removeAttribute('class');
}

/** Ensures `<pre>` wraps its content in a single `<code>` element before setting a language class. */
function ensureCodeChild(doc: Document, pre: HTMLPreElement): HTMLElement {
  const existing = pre.querySelector<HTMLElement>(':scope > code');
  if (existing && pre.children.length === 1) return existing;
  const code = doc.createElement('code');
  while (pre.firstChild) code.append(pre.firstChild);
  pre.append(code);
  return code;
}

export function setBlockLanguage(editor: Editor, pre: HTMLPreElement, langId: CodeLanguageId): void {
  const doc = editor.getDoc();
  editor.undoManager.transact(() => {
    const code = ensureCodeChild(doc, pre);
    if (isPlainCodeDom(code) && code.querySelector('br:not([data-mce-bogus])')) {
      const normalized = blockToCodeText(code);
      code.replaceChildren(...(normalized ? [doc.createTextNode(normalized)] : [makeBogusBr(doc)]));
    }
    stripLanguageClasses(pre);
    stripLanguageClasses(code);
    if (langId !== 'plaintext') code.classList.add(`language-${langId}`);
  });
  editor.nodeChanged();
  editor.dispatch('change');
}

/** True when `root` holds only plain text and `<br>` / bogus nodes (safe to rewrite as one Text node). */
function isPlainCodeDom(root: HTMLElement): boolean {
  for (const el of root.querySelectorAll('*')) {
    if (el.nodeName !== 'BR' && !el.hasAttribute('data-mce-bogus')) return false;
  }
  return true;
}

/** Reads logical plain text from `root`, ignoring bogus `<br>` elements and treating real `<br>` as `\n`. */
function readCodeText(root: HTMLElement): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (isBogus(node)) return;
    if (node.nodeType === Node.TEXT_NODE) parts.push((node as Text).data);
    else if (node.nodeName === 'BR') parts.push('\n');
    else node.childNodes.forEach(walk);
  };
  root.childNodes.forEach(walk);
  return parts.join('');
}

/** Character index of `(container, offset)` inside `readCodeText(root)`. */
function offsetInCode(root: HTMLElement, container: Node, offset: number): number {
  let chars = 0;
  const addFull = (node: Node) => {
    if (isBogus(node)) return;
    if (node.nodeType === Node.TEXT_NODE) chars += (node as Text).data.length;
    else if (node.nodeName === 'BR') chars += 1;
    else node.childNodes.forEach(addFull);
  };
  const find = (node: Node): boolean => {
    if (node === container) {
      if (node.nodeType === Node.TEXT_NODE) {
        chars += Math.min(offset, (node as Text).data.length);
      } else {
        const end = Math.min(offset, node.childNodes.length);
        for (let i = 0; i < end; i++) addFull(node.childNodes[i]);
      }
      return true;
    }
    if (isBogus(node)) return false;
    if (node.nodeType === Node.TEXT_NODE) {
      chars += (node as Text).data.length;
      return false;
    }
    if (node.nodeName === 'BR') {
      chars += 1;
      return false;
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      if (find(node.childNodes[i])) return true;
    }
    return false;
  };
  if (!find(root)) return readCodeText(root).length;
  return chars;
}

function makeBogusBr(doc: Document): HTMLBRElement {
  const br = doc.createElement('br');
  br.setAttribute('data-mce-bogus', '1');
  return br;
}

/** Replaces `root` with `text` and selects `[start, end]`, adding a bogus `<br>` when empty or ending in `\n` so trailing empty lines render. */
function writeCodeTextAndSelect(editor: Editor, root: HTMLElement, text: string, start: number, end: number): void {
  const doc = editor.getDoc();
  const rng = doc.createRange();
  if (!text) {
    root.replaceChildren(makeBogusBr(doc));
    rng.setStart(root, 0);
    rng.collapse(true);
  } else {
    const textNode = doc.createTextNode(text);
    if (text.endsWith('\n')) root.replaceChildren(textNode, makeBogusBr(doc));
    else root.replaceChildren(textNode);
    const clampedStart = Math.max(0, Math.min(start, text.length));
    const clampedEnd = Math.max(clampedStart, Math.min(end, text.length));
    rng.setStart(textNode, clampedStart);
    rng.setEnd(textNode, clampedEnd);
  }
  editor.selection.setRng(rng);
}

/** Moves the caret to the block right after `pre`, creating an empty `<p>` if `pre` is the last child. */
function exitBelowPre(editor: Editor, pre: HTMLPreElement): void {
  const doc = editor.getDoc();
  let next = pre.nextElementSibling as HTMLElement | null;
  if (!next) {
    editor.undoManager.transact(() => {
      const p = doc.createElement('p');
      p.append(makeBogusBr(doc));
      pre.after(p);
      next = p;
    });
    editor.dispatch('change');
  }
  if (next) {
    editor.focus();
    editor.selection.setCursorLocation(next, 0);
    editor.nodeChanged();
  }
}

export function toggleInlineCode(editor: Editor): void {
  if (selectedPre(editor)) return;
  editor.undoManager.transact(() => {
    editor.focus();
    editor.formatter.toggle('code');
    editor.nodeChanged();
  });
}

/** Unwraps `pre` back into `<p>` paragraph(s), one per line. */
function unwrapCodeBlock(editor: Editor, pre: HTMLPreElement): void {
  const doc = editor.getDoc();
  const lines = readCodeText(codeRootOf(pre)).split('\n');
  editor.undoManager.transact(() => {
    const paragraphs = lines.map((line) => {
      const p = doc.createElement('p');
      if (line) p.textContent = line;
      else p.append(makeBogusBr(doc));
      return p;
    });
    pre.replaceWith(...paragraphs);
    const first = paragraphs[0];
    editor.focus();
    editor.selection.setCursorLocation(first, 0);
    editor.nodeChanged();
  });
}

/** Extracts plain code lines from an HTML block (`<p>`, `<div>`, …), turning `<br>` into `\n` and `&nbsp;` into regular spaces. */
function blockToCodeText(block: Element): string {
  const parts: string[] = [];
  let endedWithBr = false;
  const walk = (node: Node) => {
    if (isBogus(node)) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const data = (node as Text).data.replace(/\u00a0/g, ' ');
      if (data) {
        parts.push(data);
        endedWithBr = false;
      }
    } else if (node.nodeName === 'BR') {
      parts.push('\n');
      endedWithBr = true;
    } else {
      node.childNodes.forEach(walk);
    }
  };
  block.childNodes.forEach(walk);
  const raw = parts.join('');
  // A single trailing `<br>` inside `<p>...</p>` or `<p><br></p>` is an HTML line terminator/filler, not an extra blank line.
  return endedWithBr && raw.endsWith('\n') ? raw.slice(0, -1) : raw;
}

/** Inserts a `<pre><code>` block (or wraps the selected blocks into one), or unwraps when `toggle` is true and already inside `<pre>`. */
export function applyCodeBlock(editor: Editor, langId: CodeLanguageId, toggle: boolean): void {
  const existing = selectedPre(editor);
  if (existing) {
    if (toggle) unwrapCodeBlock(editor, existing);
    else setBlockLanguage(editor, existing, langId);
    return;
  }
  const doc = editor.getDoc();
  editor.undoManager.transact(() => {
    const pre = doc.createElement('pre');
    const code = doc.createElement('code');
    if (langId !== 'plaintext') code.className = `language-${langId}`;
    pre.append(code);

    const rawBlocks = editor.selection.getSelectedBlocks().filter((b) => /^(P|DIV|H[1-6]|BLOCKQUOTE)$/.test(b.nodeName));
    // Keep leaf blocks sharing the same parent container so `<p>a<br>b</p>` converts cleanly anywhere (body, div, blockquote, td).
    const leafBlocks = rawBlocks.filter((b) => !rawBlocks.some((other) => other !== b && b.contains(other)));
    const firstParent = leafBlocks[0]?.parentElement;
    const blocks = firstParent && leafBlocks.every((b) => b.parentElement === firstParent) ? leafBlocks : [];

    if (blocks.length > 0) {
      const text = blocks.map(blockToCodeText).join('\n');
      blocks[0].before(pre);
      blocks.forEach((b) => b.remove());
      editor.focus();
      writeCodeTextAndSelect(editor, code, text, text.length, text.length);
    } else {
      const holder = doc.createElement('div');
      holder.innerHTML = editor.selection.getContent({ format: 'html' });
      const selected = blockToCodeText(holder).replace(/\r\n?/g, '\n');
      code.append(selected ? doc.createTextNode(selected) : makeBogusBr(doc));
      editor.insertContent(pre.outerHTML);
      const inserted = selectedPre(editor) ?? editor.getBody().querySelector('pre:last-of-type');
      if (inserted) {
        const insertedCode = codeRootOf(inserted as HTMLPreElement);
        editor.focus();
        writeCodeTextAndSelect(editor, insertedCode, selected, selected.length, selected.length);
      }
    }
    editor.nodeChanged();
  });
}

interface HighlightRegistry {
  set(name: string, highlight: unknown): void;
  delete(name: string): void;
}

interface HighlightWindow {
  CSS?: { highlights?: HighlightRegistry };
  Highlight?: new (...ranges: AbstractRange[]) => unknown;
  StaticRange?: new (init: StaticRangeInit) => StaticRange;
}

interface CachedTokens {
  lang: string;
  text: string;
  tokens: CodeToken[];
}

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

function collectSegments(root: HTMLElement): { text: string; segments: TextSegment[] } {
  const segments: TextSegment[] = [];
  const parts: string[] = [];
  let pos = 0;
  const walk = (node: Node) => {
    if (isBogus(node)) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const data = (node as Text).data;
      if (data.length > 0) {
        segments.push({ node: node as Text, start: pos, end: pos + data.length });
        parts.push(data);
        pos += data.length;
      }
    } else if (node.nodeName === 'BR') {
      parts.push('\n');
      pos += 1;
    } else {
      node.childNodes.forEach(walk);
    }
  };
  root.childNodes.forEach(walk);
  return { text: parts.join(''), segments };
}

function createSyntaxHighlighter(editor: Editor): { refresh: () => void; clear: () => void } {
  const cache = new WeakMap<Element, CachedTokens>();

  const clear = () => {
    const win = editor.getDoc()?.defaultView as unknown as HighlightWindow | null;
    const reg = win?.CSS?.highlights;
    if (!reg) return;
    for (const kind of TOKEN_KINDS) reg.delete(`nw-tok-${kind}`);
  };

  const refresh = () => {
    const doc = editor.getDoc();
    const body = editor.getBody();
    const win = doc?.defaultView as unknown as HighlightWindow | null;
    const reg = win?.CSS?.highlights;
    const HighlightCtor = win?.Highlight;
    const StaticRangeCtor = win?.StaticRange;
    if (!doc || !body || !reg || !HighlightCtor || !StaticRangeCtor) return;

    const byKind: Record<TokenKind, AbstractRange[]> = {
      comment: [], keyword: [], string: [], variable: [], command: [], number: [], operator: [], type: [],
    };

    for (const pre of body.querySelectorAll<HTMLPreElement>('pre')) {
      const tag = getBlockLanguageTag(pre);
      const lang = normalizeCodeLanguage(tag);
      if (!lang || lang === 'plaintext') continue;
      const root = codeRootOf(pre);
      const { text, segments } = collectSegments(root);
      if (!text || !segments.length) continue;

      let cached = cache.get(pre);
      if (!cached || cached.lang !== lang || cached.text !== text) {
        cached = { lang, text, tokens: tokenizeCode(lang, text) };
        cache.set(pre, cached);
      }

      let segIdx = 0;
      for (const tok of cached.tokens) {
        while (segIdx < segments.length && segments[segIdx].end <= tok.start) segIdx++;
        for (let k = segIdx; k < segments.length && segments[k].start < tok.end; k++) {
          const seg = segments[k];
          const s = Math.max(tok.start, seg.start) - seg.start;
          const e = Math.min(tok.end, seg.end) - seg.start;
          if (s < e) {
            byKind[tok.kind].push(new StaticRangeCtor({
              startContainer: seg.node,
              startOffset: s,
              endContainer: seg.node,
              endOffset: e,
            }));
          }
        }
      }
    }

    for (const kind of TOKEN_KINDS) {
      const name = `nw-tok-${kind}`;
      if (byKind[kind].length > 0) reg.set(name, new HighlightCtor(...byKind[kind]));
      else reg.delete(name);
    }
  };

  return { refresh, clear };
}

async function writeClipboardText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Fall back to a temporary textarea when the Clipboard API is restricted.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

function mountCornerBar(editor: Editor, labels: CodeBlockLabels, onLanguageChanged: () => void): () => void {
  ensureBarStyle();
  const editArea = editor.getContainer()?.querySelector<HTMLElement>('.tox-edit-area');
  const iframe = editArea?.querySelector<HTMLIFrameElement>('iframe');
  const doc = editor.getDoc();
  if (!editArea || !iframe || !doc) return () => {};

  const bar = document.createElement('div');
  bar.className = 'nw-code-bar';
  bar.hidden = true;

  const select = document.createElement('select');
  select.className = 'nw-code-lang';
  select.setAttribute('aria-label', labels.language);
  for (const lang of CODE_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang.id;
    opt.textContent = lang.id === 'plaintext' ? labels.plainText : lang.label;
    select.append(opt);
  }

  const badge = document.createElement('span');
  badge.className = 'nw-code-lang-badge';
  badge.hidden = true;

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'nw-code-copy';
  const setCopyState = (copied: boolean) => {
    const label = copied ? labels.copied : labels.copy;
    copyBtn.classList.toggle('copied', copied);
    copyBtn.setAttribute('aria-label', label);
    copyBtn.title = label;
    copyBtn.innerHTML = copied ? CHECK_SVG : COPY_SVG;
  };
  setCopyState(false);

  bar.append(select, badge, copyBtn);
  editArea.append(bar);

  let hoveredPre: HTMLPreElement | null = null;
  let focusedPre: HTMLPreElement | null = null;
  let currentPre: HTMLPreElement | null = null;
  let barInteracting = false;
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  const syncControls = (pre: HTMLPreElement) => {
    const readOnly = editor.mode.isReadOnly();
    const rawTag = getBlockLanguageTag(pre);
    const known = normalizeCodeLanguage(rawTag);

    select.hidden = readOnly;
    if (!readOnly) {
      const extra = select.querySelector<HTMLOptionElement>('option[data-custom="1"]');
      if (known) {
        extra?.remove();
        select.value = known;
      } else {
        const opt = extra ?? document.createElement('option');
        opt.dataset.custom = '1';
        opt.value = `__raw__:${rawTag}`;
        opt.textContent = rawTag;
        if (!extra) select.append(opt);
        select.value = opt.value;
      }
    }

    if (readOnly && rawTag) {
      badge.hidden = false;
      badge.textContent = codeLanguageLabel(rawTag);
    } else {
      badge.hidden = true;
    }
  };

  const updatePosition = () => {
    const body = editor.getBody();
    if (hoveredPre && !body.contains(hoveredPre)) hoveredPre = null;
    if (focusedPre && !body.contains(focusedPre)) focusedPre = null;
    if (currentPre && !body.contains(currentPre)) currentPre = null;

    const target = barInteracting && currentPre ? currentPre : (hoveredPre ?? focusedPre);
    if (!target) {
      bar.hidden = true;
      currentPre = null;
      return;
    }

    const preRect = target.getBoundingClientRect();
    const iframeRect = iframe.getBoundingClientRect();
    const areaRect = editArea.getBoundingClientRect();
    if (iframeRect.width <= 0 || iframeRect.height <= 0 || preRect.bottom < 30 || preRect.top > iframeRect.height - 16 || preRect.width < 40) {
      bar.hidden = true;
      return;
    }

    if (currentPre !== target) {
      currentPre = target;
      if (copyTimer) {
        clearTimeout(copyTimer);
        copyTimer = null;
        setCopyState(false);
      }
    }
    if (document.activeElement !== select) syncControls(target);

    const frameTop = iframeRect.top + iframe.clientTop - areaRect.top;
    const frameLeft = iframeRect.left + iframe.clientLeft;
    const clampedTop = Math.max(4, Math.min(preRect.top + 3, preRect.bottom - 28));
    const rightFromArea = areaRect.right - (frameLeft + Math.min(preRect.right - 5, iframe.clientWidth - 5));

    bar.hidden = false;
    bar.style.top = `${Math.round(frameTop + clampedTop)}px`;
    bar.style.right = `${Math.max(4, Math.round(rightFromArea))}px`;
  };

  const onMouseMove = (e: MouseEvent) => {
    const pre = closestPre(e.target as Node | null);
    if (pre !== hoveredPre) {
      hoveredPre = pre;
      updatePosition();
    }
  };
  const onMouseLeave = () => {
    if (hoveredPre) {
      hoveredPre = null;
      updatePosition();
    }
  };
  const onSelection = () => {
    focusedPre = editor.mode.isReadOnly() ? null : selectedPre(editor);
    updatePosition();
  };

  bar.addEventListener('mouseenter', () => { barInteracting = true; });
  bar.addEventListener('mouseleave', () => {
    barInteracting = document.activeElement === select;
    updatePosition();
  });
  select.addEventListener('focus', () => { barInteracting = true; });
  select.addEventListener('blur', () => {
    barInteracting = bar.matches(':hover');
    updatePosition();
  });
  select.addEventListener('change', () => {
    if (!currentPre || select.value.startsWith('__raw__:')) return;
    setBlockLanguage(editor, currentPre, select.value as CodeLanguageId);
    onLanguageChanged();
    barInteracting = false;
    editor.focus();
    updatePosition();
  });

  copyBtn.addEventListener('mousedown', (e) => e.preventDefault());
  copyBtn.addEventListener('click', () => {
    if (!currentPre) return;
    const text = readCodeText(codeRootOf(currentPre));
    void writeClipboardText(text).then(() => {
      setCopyState(true);
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copyTimer = null;
        setCopyState(false);
      }, 1500);
    });
  });

  doc.addEventListener('mousemove', onMouseMove);
  doc.documentElement.addEventListener('mouseleave', onMouseLeave);
  doc.addEventListener('scroll', updatePosition, { passive: true });
  editor.on('NodeChange SetContent input keyup mouseup SwitchMode', onSelection);

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updatePosition) : null;
  ro?.observe(editArea);

  return () => {
    if (copyTimer) clearTimeout(copyTimer);
    ro?.disconnect();
    doc.removeEventListener('mousemove', onMouseMove);
    doc.documentElement.removeEventListener('mouseleave', onMouseLeave);
    doc.removeEventListener('scroll', updatePosition);
    bar.remove();
  };
}

function handlePreKeydown(editor: Editor, e: KeyboardEvent, refreshHighlights: () => void): void {
  if (editor.mode.isReadOnly()) return;
  const pre = selectedPre(editor);
  if (!pre) return;

  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey) {
    e.preventDefault();
    e.stopPropagation();
    exitBelowPre(editor, pre);
    return;
  }

  const root = codeRootOf(pre);
  if (!isPlainCodeDom(root)) return;

  if (e.key === 'ArrowDown' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !pre.nextElementSibling) {
    const rng = editor.selection.getRng();
    if (rng.collapsed) {
      const text = readCodeText(root);
      const pos = offsetInCode(root, rng.startContainer, rng.startOffset);
      if (!text.slice(pos).includes('\n')) {
        e.preventDefault();
        e.stopPropagation();
        exitBelowPre(editor, pre);
        return;
      }
    }
  }

  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    e.stopPropagation();
    const rng = editor.selection.getRng();
    const text = readCodeText(root);
    const start = offsetInCode(root, rng.startContainer, rng.startOffset);
    const end = rng.collapsed ? start : offsetInCode(root, rng.endContainer, rng.endOffset);
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const indent = /^[ \t]*/.exec(text.slice(lineStart, start))?.[0] ?? '';
    const insert = `\n${indent}`;
    const next = text.slice(0, start) + insert + text.slice(end);
    const caret = start + insert.length;
    editor.undoManager.transact(() => writeCodeTextAndSelect(editor, root, next, caret, caret));
    refreshHighlights();
    editor.dispatch('input');
    return;
  }

  if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    e.stopPropagation();
    const rng = editor.selection.getRng();
    const text = readCodeText(root);
    const start = offsetInCode(root, rng.startContainer, rng.startOffset);
    const end = rng.collapsed ? start : offsetInCode(root, rng.endContainer, rng.endOffset);

    if (!e.shiftKey && !text.slice(start, end).includes('\n')) {
      const lineStart = text.lastIndexOf('\n', start - 1) + 1;
      const pad = ' '.repeat(4 - ((start - lineStart) % 4));
      const next = text.slice(0, start) + pad + text.slice(end);
      const caret = start + pad.length;
      editor.undoManager.transact(() => writeCodeTextAndSelect(editor, root, next, caret, caret));
    } else {
      const blockStart = text.lastIndexOf('\n', start - 1) + 1;
      // Exclude a trailing line when the selection ends right at column 0 after `\n`.
      const effectiveEnd = end > start && text[end - 1] === '\n' ? end - 1 : end;
      const lineEndIdx = text.indexOf('\n', effectiveEnd);
      const blockEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
      const lines = text.slice(blockStart, blockEnd).split('\n');

      let firstDelta = 0;
      let totalDelta = 0;
      const updated = lines.map((line, idx) => {
        if (!e.shiftKey) {
          if (idx === 0) firstDelta = 4;
          totalDelta += 4;
          return `    ${line}`;
        }
        const removed = line.startsWith('\t') ? 1 : (/^ {1,4}/.exec(line)?.[0].length ?? 0);
        if (idx === 0) firstDelta = -removed;
        totalDelta -= removed;
        return line.slice(removed);
      });

      const next = text.slice(0, blockStart) + updated.join('\n') + text.slice(blockEnd);
      const newStart = Math.max(blockStart, start + firstDelta);
      const newEnd = start === end ? newStart : Math.max(newStart, end + totalDelta);
      editor.undoManager.transact(() => writeCodeTextAndSelect(editor, root, next, newStart, newEnd));
    }
    refreshHighlights();
    editor.dispatch('input');
  }
}

function handlePrePaste(editor: Editor, e: ClipboardEvent, refreshHighlights: () => void): void {
  if (editor.mode.isReadOnly()) return;
  const pre = selectedPre(editor);
  if (!pre) return;
  const plain = e.clipboardData?.getData('text/plain');
  if (plain === undefined || plain === '') return;
  const root = codeRootOf(pre);
  if (!isPlainCodeDom(root)) return;

  e.preventDefault();
  e.stopImmediatePropagation();
  const normalized = plain.replace(/\r\n?/g, '\n');
  const rng = editor.selection.getRng();
  const text = readCodeText(root);
  const start = offsetInCode(root, rng.startContainer, rng.startOffset);
  const end = rng.collapsed ? start : offsetInCode(root, rng.endContainer, rng.endOffset);
  const next = text.slice(0, start) + normalized + text.slice(end);
  const caret = start + normalized.length;
  editor.undoManager.transact(() => writeCodeTextAndSelect(editor, root, next, caret, caret));
  refreshHighlights();
  editor.dispatch('input');
}

export function setupCodeBlocks(editor: Editor, labels: CodeBlockLabels = DEFAULT_CODE_LABELS): void {
  let lastLanguage: CodeLanguageId = 'plaintext';
  const highlighter = createSyntaxHighlighter(editor);
  let unmountBar: (() => void) | null = null;

  editor.ui.registry.addIcon('nw-code-inline', INLINE_CODE_ICON);

  editor.ui.registry.addToggleButton('codeinline', {
    icon: 'nw-code-inline',
    tooltip: labels.inlineCode,
    onAction: () => toggleInlineCode(editor),
    onSetup: (api) => {
      const update = () => {
        const inPre = !!selectedPre(editor);
        api.setEnabled(editor.selection.isEditable() && !inPre);
        api.setActive(!inPre && editor.formatter.match('code'));
      };
      editor.on('NodeChange', update);
      update();
      return () => editor.off('NodeChange', update);
    },
  });

  editor.ui.registry.addSplitButton('codeblock', {
    icon: 'code-sample',
    tooltip: labels.codeBlock,
    select: (value) => {
      const pre = selectedPre(editor);
      if (!pre) return false;
      return normalizeCodeLanguage(getBlockLanguageTag(pre)) === value;
    },
    fetch: (callback) => {
      callback(CODE_LANGUAGES.map((lang) => ({
        type: 'choiceitem' as const,
        value: lang.id,
        text: lang.id === 'plaintext' ? labels.plainText : lang.label,
      })));
    },
    onAction: () => {
      applyCodeBlock(editor, lastLanguage, true);
      highlighter.refresh();
    },
    onItemAction: (_api, value) => {
      const langId = value as CodeLanguageId;
      lastLanguage = langId;
      applyCodeBlock(editor, langId, false);
      highlighter.refresh();
    },
    onSetup: (api) => {
      const update = () => {
        api.setEnabled(editor.selection.isEditable());
        api.setActive(!!selectedPre(editor));
      };
      editor.on('NodeChange', update);
      update();
      return () => editor.off('NodeChange', update);
    },
  });

  editor.on('keydown', (e) => handlePreKeydown(editor, e as unknown as KeyboardEvent, highlighter.refresh), true);

  editor.on('init', () => {
    const doc = editor.getDoc();
    // Capture paste before HugeRTE's clipboard filter so pasting inside `<pre>` inserts clean plain text.
    doc.addEventListener('paste', (e) => handlePrePaste(editor, e, highlighter.refresh), true);
    // Clicking below a trailing `<pre>` appends an empty paragraph so the user is never trapped at the end of a note.
    doc.addEventListener('mousedown', (e) => {
      if (editor.mode.isReadOnly() || e.button !== 0) return;
      const body = editor.getBody();
      if (e.target !== body && e.target !== doc.documentElement) return;
      const last = body.lastElementChild;
      if (last?.nodeName === 'PRE' && e.clientY > last.getBoundingClientRect().bottom + 4) {
        e.preventDefault();
        exitBelowPre(editor, last as HTMLPreElement);
      }
    });
    unmountBar = mountCornerBar(editor, labels, highlighter.refresh);
    highlighter.refresh();
  });

  editor.on('SetContent input change undo redo ExecCommand', highlighter.refresh);
  editor.on('remove', () => {
    unmountBar?.();
    unmountBar = null;
    highlighter.clear();
  });
}
