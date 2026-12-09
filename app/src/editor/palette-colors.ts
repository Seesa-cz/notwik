// Text and highlight colors of the toolbar write palette classes (nw-<name>, nw-bg-<name>) instead of inline hex (D43).
// The toolbar swatches are the palette in the current theme; a swatch is mapped back to its name by its hex value.
import { paletteNames } from '@notwik/core';
import type { Editor } from 'hugerte';
import { CONTENT_THEME_EVENT, paletteSwatches } from './content-theme';

type CommandCallback = Parameters<Editor['addCommand']>[1];

type Kind = 'text' | 'bg';
const KIND: Record<string, Kind> = { forecolor: 'text', hilitecolor: 'bg' };
const NATIVE: Record<Kind, string> = { text: 'forecolor', bg: 'hilitecolor' };
const classOf = (kind: Kind, name: string) => (kind === 'text' ? `nw-${name}` : `nw-bg-${name}`);
const formatOf = (kind: Kind, name: string) => `nw-${kind}-${name}`;
const title = (name: string) => name[0].toUpperCase() + name.slice(1);
const OPTION: Record<Kind, string> = { text: 'color_map_foreground', bg: 'color_map_background' };
const BUTTON: Record<Kind, string> = { text: 'forecolor', bg: 'backcolor' };
const hexKey = (hex: string) => `#${hex.replace(/^#/, '')}`.toLowerCase();

interface Swatch {
  text: string;
  value: string;
  icon: string;
  type: string;
}

/** HugeRTE options that limit the color menus to the palette. */
export function paletteColorOptions(): Record<string, unknown> {
  const map = (kind: Kind) => paletteSwatches(kind).flatMap(([name, hex]) => [hex.slice(1), title(name)]);
  return { color_map_foreground: map('text'), color_map_background: map('bg'), color_cols: 6, custom_colors: false };
}

/** Makes the color commands of the toolbar apply and remove palette classes. */
export function setupPaletteColors(editor: Editor): void {
  // Hex → palette name for every theme this editor has shown: the split button keeps the hex of the last used color,
  // which stays valid after a theme change. The current theme wins when two themes share a hex.
  const names: Record<Kind, Map<string, string>> = { text: new Map(), bg: new Map() };
  const learn = () => {
    for (const kind of ['text', 'bg'] as const) {
      const now = new Map(paletteSwatches(kind).map(([name, hex]) => [hexKey(hex), name]));
      for (const [hex, name] of names[kind]) if (!now.has(hex)) now.set(hex, name);
      names[kind] = now;
    }
  };
  learn();
  // The palette name of the last color used per button, to show it in the new theme.
  const last: Record<Kind, string | undefined> = { text: undefined, bg: undefined };
  editor.on('TextColorChange', (e: { name: string; color: string }) => {
    const kind = e.name === BUTTON.text ? 'text' : e.name === BUTTON.bg ? 'bg' : undefined;
    if (kind) last[kind] = e.color ? names[kind].get(hexKey(e.color)) : undefined;
  });

  // The color menus read the option array their button was registered with on every opening; it is refilled in place.
  const refresh = () => {
    learn();
    for (const kind of ['text', 'bg'] as const) {
      const swatches = editor.options.get(OPTION[kind]) as Swatch[] | undefined;
      if (Array.isArray(swatches)) {
        const fresh = paletteSwatches(kind).map(([name, hex]) => ({ text: title(name), value: `#${hex.slice(1).toUpperCase()}`, icon: 'checkmark', type: 'choiceitem' }));
        swatches.splice(0, swatches.length, ...fresh);
      }
      const name = last[kind];
      const hex = name && paletteSwatches(kind).find(([n]) => n === name)?.[1];
      if (hex) editor.dispatch('TextColorChange', { name: BUTTON[kind], color: `#${hex.slice(1).toUpperCase()}` });
    }
  };
  editor.on(CONTENT_THEME_EVENT, refresh);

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
      const name = kind && names[kind].get(hexKey(value));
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
