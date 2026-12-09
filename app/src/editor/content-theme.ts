// Theme for the note content (D43, D45): the editor iframe is a separate document, so the theme colors are written into a <style> inside it.
// The style holds the canvas, text and link colors and the palette classes of the HTML note profile (spec T79).
import { blockAliases, paletteNames } from '@notwik/core';
import type { Editor } from 'hugerte';

const ID = 'nw-content-theme';
/** Editor event fired after the content theme of the editor changed. */
export const CONTENT_THEME_EVENT = 'NwContentTheme';
let css = '';
let current: Readonly<Record<string, string>> = {};
const editors = new Set<Editor>();

/** The stylesheet for a note document from the merged theme values (every key present). */
export function contentThemeCss(values: Readonly<Record<string, string>>): string {
  const variable = (key: string) => `var(--nw-${key})`;
  const vars = ['background', 'text', 'link', ...paletteNames.flatMap((n) => [`palette-${n}`, `palette-${n}-bg`, `palette-${n}-on`])];
  const rules = [
    `:root{${vars.map((k) => `--nw-${k}:${values[k]}`).join(';')}}`,
    `html,body{background-color:${variable('background')}}`,
    `body{color:${variable('text')}}`,
    `a{color:${variable('link')}}`,
  ];
  // Block aliases come first, so an explicit nw-bg-* / nw-<name> on the same element wins.
  for (const [alias, name] of Object.entries(blockAliases)) {
    rules.push(`div.${alias},p.${alias},blockquote.${alias}{background-color:${variable(`palette-${name}-bg`)};color:${variable(`palette-${name}-on`)};border-left:4px solid ${variable(`palette-${name}`)};padding:.4em .8em}`);
  }
  for (const n of paletteNames) rules.push(`.nw-bg-${n}{background-color:${variable(`palette-${n}-bg`)};color:${variable(`palette-${n}-on`)}}`);
  for (const n of paletteNames) rules.push(`.nw-${n}{color:${variable(`palette-${n}`)}}`);
  for (const n of paletteNames) rules.push(`.nw-fill-${n}{fill:${variable(`palette-${n}`)}}`, `.nw-stroke-${n}{stroke:${variable(`palette-${n}`)}}`);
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
