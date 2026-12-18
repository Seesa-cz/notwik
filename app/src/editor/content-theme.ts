// Theme for the note content (D43, D45): the editor iframe is a separate document, so the theme colors are written into a <style> inside it.
// The style holds the canvas, text and link colors and the palette classes of the HTML note profile (spec T79).
import { CODE_LANGUAGES, blockAliases, paletteNames, type TokenKind } from '@notwik/core';
import type { Editor } from 'hugerte';

const ID = 'nw-content-theme';
/** Editor event fired after the content theme of the editor changed. */
export const CONTENT_THEME_EVENT = 'NwContentTheme';
let css = '';
let current: Readonly<Record<string, string>> = {};
const editors = new Set<Editor>();

const MONO = "'JetBrains Mono','Cascadia Code','Fira Code',Consolas,'Ubuntu Mono','DejaVu Sans Mono',monospace";

const TOKEN_PALETTE: Record<TokenKind, string> = {
  comment: 'palette-gray',
  keyword: 'palette-purple',
  string: 'palette-green',
  variable: 'palette-sky',
  command: 'palette-blue',
  number: 'palette-orange',
  operator: 'palette-red',
  type: 'palette-teal',
};

const LANGUAGE_BADGE_CSS = [
  "pre::before{position:absolute;top:5px;right:8px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-size:11px;line-height:1.3;color:var(--nw-code-badge);pointer-events:none;user-select:none}",
  ...CODE_LANGUAGES.filter((l) => l.id !== 'plaintext').map((lang) => {
    const selectors = [lang.id, ...lang.aliases].flatMap((tag) => [
      `pre:has(>code.language-${tag})::before`,
      `pre:has(>code.lang-${tag})::before`,
      `pre.language-${tag}::before`,
      `pre.lang-${tag}::before`,
    ]);
    return `${selectors.join(',')}{content:${JSON.stringify(lang.label)}}`;
  }),
].join('\n');

/** The stylesheet for a note document from the merged theme values (every key present). */
export function contentThemeCss(values: Readonly<Record<string, string>>): string {
  const variable = (key: string) => `var(--nw-${key})`;
  const vars = ['background', 'text', 'link', ...paletteNames.flatMap((n) => [`palette-${n}`, `palette-${n}-bg`, `palette-${n}-on`])];
  const extraVars = [
    `--nw-code-bg:${values['panel-background'] ?? values['palette-gray-bg'] ?? '#f7f8fa'}`,
    `--nw-inline-code-bg:${values['muted-background'] ?? values['palette-gray-bg'] ?? '#eef1f4'}`,
    `--nw-code-border:${values['border'] ?? values['palette-gray'] ?? '#d0d4d9'}`,
    `--nw-inline-code-border:${values['border-light'] ?? values['border'] ?? '#e3e6ea'}`,
    `--nw-code-badge:${values['text-subtle'] ?? values['palette-gray'] ?? '#6b7480'}`,
    `--nw-code-selection:${values['selected'] ?? '#cfe0f7'}`,
  ];
  const rules = [
    `:root{${[...vars.map((k) => `--nw-${k}:${values[k]}`), ...extraVars].join(';')}}`,
    `html,body{background-color:${variable('background')}}`,
    `body{color:${variable('text')}}`,
    `a{color:${variable('link')}}`,
    `code,pre{font-family:${MONO}}`,
    `code[class*="language-"],pre[class*="language-"]{color:inherit;text-shadow:none;background:none;font-family:${MONO};font-size:.9em;line-height:1.5;tab-size:4}`,
    'code[class*="language-"] ::selection,code[class*="language-"]::selection,pre[class*="language-"] ::selection,pre[class*="language-"]::selection{background:var(--nw-code-selection);text-shadow:none}',
    '.mce-content-body [data-mce-selected="inline-boundary"]{background-color:var(--nw-code-selection)}',
    ':where(:not(pre))>code,:not(pre)>code[class*="language-"]:not([class*="nw-bg-"]){background-color:var(--nw-inline-code-bg);border:1px solid var(--nw-inline-code-border);border-radius:4px;padding:.08em .34em;font-size:.9em;white-space:normal}',
    ':where(pre),pre[class*="language-"]:not([class*="nw-bg-"]){position:relative;background-color:var(--nw-code-bg);color:var(--nw-text);border:1px solid var(--nw-code-border);border-radius:6px;padding:.85em 1em;margin:.75em 0;overflow-x:auto;font-size:.9em;line-height:1.5;tab-size:4;white-space:pre}',
    'pre>code,pre>code[class*="language-"]{background:none;border:0;border-radius:0;padding:0;font-size:inherit;color:inherit;white-space:inherit}',
    LANGUAGE_BADGE_CSS,
  ];
  // Block aliases come first, so an explicit nw-bg-* / nw-<name> on the same element wins.
  for (const [alias, name] of Object.entries(blockAliases)) {
    rules.push(`div.${alias},p.${alias},blockquote.${alias}{background-color:${variable(`palette-${name}-bg`)};color:${variable(`palette-${name}-on`)};border-left:4px solid ${variable(`palette-${name}`)};padding:.4em .8em}`);
  }
  for (const n of paletteNames) rules.push(`.nw-bg-${n}{background-color:${variable(`palette-${n}-bg`)};color:${variable(`palette-${n}-on`)}}`);
  for (const n of paletteNames) rules.push(`.nw-${n}{color:${variable(`palette-${n}`)}}`);
  for (const n of paletteNames) rules.push(`.nw-fill-${n}{fill:${variable(`palette-${n}`)}}`, `.nw-stroke-${n}{stroke:${variable(`palette-${n}`)}}`);
  for (const [kind, paletteKey] of Object.entries(TOKEN_PALETTE)) {
    if (values[paletteKey]) rules.push(`::highlight(nw-tok-${kind}){color:${values[paletteKey]}}`);
  }
  return rules.join('\n');
}

function apply(editor: Editor): void {
  const doc = editor.getDoc();
  if (!doc || !css) return;
  let style = doc.getElementById(ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = ID;
    doc.head.append(style);
  }
  style.textContent = css;
  // The toolbar swatches follow the theme too (palette-colors.ts).
  editor.dispatch(CONTENT_THEME_EVENT);
}

/** Applies a theme to every editor that follows it, now and when it is created later. */
export function setContentTheme(values: Readonly<Record<string, string>>): void {
  current = values;
  css = contentThemeCss(values);
  editors.forEach(apply);
}

/** Lets the editor show the note content in the current theme. */
export function followContentTheme(editor: Editor): void {
  editors.add(editor);
  editor.on('init', () => apply(editor));
  editor.on('remove', () => editors.delete(editor));
}

/** The palette as the current theme shows it: `[name, hex]` per name, for text (`kind` 'text') or highlight ('bg') colors. */
export function paletteSwatches(kind: 'text' | 'bg'): [string, string][] {
  return paletteNames.map((n) => [n, current[kind === 'text' ? `palette-${n}` : `palette-${n}-bg`] ?? '#808080']);
}
