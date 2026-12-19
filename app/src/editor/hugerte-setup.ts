// HugeRTE configuration that keeps arbitrary HTML and inline SVG (decision D9); shared by test page and Tauri app.
import type { Editor } from 'hugerte';
import '../theme';
import { ensureEditorSkin } from './skin';
import { setupClipboardColors } from './clipboard-colors';
import { followContentTheme } from './content-theme';
import { paletteColorOptions, setupPaletteColors } from './palette-colors';
import contentUiCss from 'hugerte/skins/ui/oxide/content.min.css?inline';
import contentCss from 'hugerte/skins/content/default/content.min.css?inline';
import { sanitizeBody } from '@notwik/core';
import { language } from '../i18n';
import { setupChecklist } from './checklist';
import { DEFAULT_CODE_LABELS, setupCodeBlocks, type CodeBlockLabels } from './code-blocks';
import { claimImageContent, setupImages, type ImageOptions } from './images';
import { setupLinks, type LinkOptions } from './links';
import { placeholderCss, setupPlaceholder, type PlaceholderOptions } from './placeholder';

const SVG_TAGS = 'svg,g,defs,linearGradient,radialGradient,stop,rect,circle,ellipse,line,polyline,polygon,path,text,tspan,use,symbol,title,desc,clipPath,mask,pattern,marker,image';

export interface EditorOptions {
  height?: number | string;
  /** Replaces the default paste filter (plain sanitizing). */
  paste?: (html: string) => string;
  checklistLabel?: string;
  code?: Partial<CodeBlockLabels>;
  links?: LinkOptions;
  images?: ImageOptions;
  placeholder?: PlaceholderOptions;
}

let loadedHugeRte: Promise<typeof import('hugerte').default> | null = null;
let csLoaded = false;

/**
 * Loads `hugerte` core before its IIFE model, theme, icon and plugin scripts, which expect `window.hugerte` to exist already
 * (bundlers wrap `hugerte.js` as a lazy CommonJS factory while the plugins execute as top-level side effects).
 */
function ensureHugeRte() {
  loadedHugeRte ??= (async () => {
    const { default: hugerte } = await import('hugerte');
    await import('./hugerte-plugins');
    return hugerte;
  })();
  return loadedHugeRte;
}

export async function createHugeRte(target: HTMLElement, options: EditorOptions = {}): Promise<Editor> {
  const [hugerte] = await Promise.all([ensureHugeRte(), ensureEditorSkin()]);
  // The interface language of the editor follows the UI language chosen at startup; English is HugeRTE's own.
  if (language === 'cs' && !csLoaded) {
    const { czech } = await import('./lang-cs');
    hugerte.addI18n('cs', czech);
    csLoaded = true;
  }
  const {
    height = 700, paste = sanitizeBody, checklistLabel = 'Checklist',
    links = { insertLabel: 'Link to note', insert: () => {}, follow: () => {} },
    placeholder = { label: 'Load remote content', load: () => {} },
  } = options;
  const [editor] = await hugerte.init({
    target,
    height,
    // The editor fills the space the window gives it; a resize handle could only shrink it for good (T124).
    resize: false,
    menubar: false,
    language: language === 'cs' ? 'cs' : 'en',
    // Keep every button visible; the default hides the overflow behind a '…' button.
    toolbar_mode: 'wrap',
    plugins: 'table lists link image code',
    toolbar: 'undo redo | blocks | bold italic underline strikethrough codeblock | forecolor backcolor | bullist numlist checklist | table link notelink image | code',
    // Keep boundary navigation on inline `<code>` without injecting ZWSP caret markers around `<pre><code>` blocks.
    inline_boundaries_selector: 'a[href],code:not(pre code),sub,sup,span.mce-annotation',
    ...paletteColorOptions(),
    skin: false,
    content_css: false,
    content_style: `${contentUiCss}\n${contentCss}\n${placeholderCss(placeholder.label)}`,
    valid_elements: '*[*]',
    extended_valid_elements: `${SVG_TAGS.split(',').map((t) => `${t}[*]`).join(',')},style[*],details[*],summary[*],input[*]`,
    custom_elements: 'notwik-unknown',
    valid_children: '+body[style],+div[style],+p[svg],+li[input]',
    verify_html: false,
    entity_encoding: 'raw',
    convert_urls: false,
    forced_root_block: 'p',
    paste_remove_styles_if_webkit: false,
    paste_webkit_styles: 'all',
    paste_preprocess: (editor: Editor, args: { content: string }) => {
      args.content = options.images && claimImageContent(editor, args.content, options.images) ? '' : paste(args.content);
    },
    setup: (e: Editor) => {
      followContentTheme(e);
      setupPaletteColors(e);
      setupClipboardColors(e);
      setupChecklist(e, checklistLabel);
      setupCodeBlocks(e, { ...DEFAULT_CODE_LABELS, ...options.code });
      setupLinks(e, links);
      if (options.images) setupImages(e, options.images);
      setupPlaceholder(e, placeholder);
    },
  });
  return editor;
}

/** Select the first occurrence of text inside the editor body. */
export function selectTextIn(editor: Editor, text: string): void {
  const doc = editor.getDoc();
  const walker = doc.createTreeWalker(editor.getBody(), NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const idx = (n as Text).data.indexOf(text);
    if (idx >= 0) {
      const rng = doc.createRange();
      rng.setStart(n, idx);
      rng.setEnd(n, idx + text.length);
      editor.focus();
      editor.selection.setRng(rng);
      return;
    }
  }
  throw new Error(`text not found: ${text}`);
}
