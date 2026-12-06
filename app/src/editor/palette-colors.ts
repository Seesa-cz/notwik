// Text and highlight colors of the toolbar write palette classes (nw-<name>, nw-bg-<name>) instead of inline hex (D43).
// The toolbar swatches are the palette in the current theme; a swatch is mapped back to its name by its hex value.
import { paletteNames } from '@notwik/core';
import type { Editor } from 'hugerte';
import { paletteSwatches } from './content-theme';

type CommandCallback = Parameters<Editor['addCommand']>[1];

type Kind = 'text' | 'bg';
const KIND: Record<string, Kind> = { forecolor: 'text', hilitecolor: 'bg' };
const NATIVE: Record<Kind, string> = { text: 'forecolor', bg: 'hilitecolor' };
const classOf = (kind: Kind, name: string) => (kind === 'text' ? `nw-${name}` : `nw-bg-${name}`);
const formatOf = (kind: Kind, name: string) => `nw-${kind}-${name}`;
const title = (name: string) => name[0].toUpperCase() + name.slice(1);

/** HugeRTE options that limit the color menus to the palette. */
export function paletteColorOptions(): Record<string, unknown> {
  const map = (kind: Kind) => paletteSwatches(kind).flatMap(([name, hex]) => [hex.slice(1), title(name)]);
  return { color_map_foreground: map('text'), color_map_background: map('bg'), color_cols: 6, custom_colors: false };
}

/** Makes the color commands of the toolbar apply and remove palette classes. */
export function setupPaletteColors(editor: Editor): void {
  // The swatches this editor was created with; the theme may change later, the mapping stays valid.
  const names: Record<Kind, Map<string, string>> = { text: new Map(), bg: new Map() };
  for (const kind of ['text', 'bg'] as const) {
    for (const [name, hex] of paletteSwatches(kind)) names[kind].set(hex.toLowerCase(), name);
  }

  const clear = (kind: Kind) => {
    for (const name of paletteNames) {
      if (editor.formatter.match(formatOf(kind, name))) editor.formatter.remove(formatOf(kind, name));
    }
    // An old inline color of the same kind would hide the class.
    editor.formatter.remove(NATIVE[kind], { value: null }, undefined, true);
  };

  editor.on('init', () => {
    for (const kind of ['text', 'bg'] as const) {
      for (const name of paletteNames) editor.formatter.register(formatOf(kind, name), { inline: 'span', classes: classOf(kind, name) });
    }
    // The silver theme passes the format name in the `ui` argument (typed boolean).
    editor.addCommand('mceApplyTextcolor', ((format: string, value: string) => {
      const kind = KIND[format];
      const name = kind && names[kind].get(`#${value.replace(/^#/, '')}`.toLowerCase());
      if (!name) return;
      editor.undoManager.transact(() => {
        editor.focus();
        clear(kind);
        editor.formatter.apply(formatOf(kind, name));
        editor.nodeChanged();
      });
    }) as unknown as CommandCallback);
    editor.addCommand('mceRemoveTextcolor', ((format: string) => {
      const kind = KIND[format];
      if (!kind) return;
      editor.undoManager.transact(() => {
        editor.focus();
        clear(kind);
        editor.nodeChanged();
      });
    }) as unknown as CommandCallback);
  });
}
