// Copy and cut put inline colors on the clipboard instead of palette classes (D43): Excel and e-mail clients ignore <style>.
// The Light variant of the palette is used, so a copy looks the same whichever theme is active. Text without a class gets no color.
// Only the plain `text/html` flavour changes; the editor's own flavour keeps the classes for pasting back into notwik.
import { inlinePaletteColors } from '@notwik/core';
import type { Editor } from 'hugerte';
import { lightPalette } from '../theme';

/** HugeRTE marks copied HTML with a leading comment that the DOM parser would drop. */
export function resolveClipboardHtml(html: string): string {
  const prefix = /^\s*(?:<!--[\s\S]*?-->\s*)*/.exec(html)![0];
  return prefix + inlinePaletteColors(html.slice(prefix.length), lightPalette());
}

export function setupClipboardColors(editor: Editor): void {
  const patch = (e: ClipboardEvent) => {
    const data = e.clipboardData;
    if (!data) return;
    const setData = data.setData.bind(data);
    // HugeRTE fills the clipboard in its own handler, which runs after this one.
    data.setData = (format: string, value: string) => setData(format, format === 'text/html' ? resolveClipboardHtml(value) : value);
  };
  editor.on('copy', (e) => patch(e as unknown as ClipboardEvent));
  editor.on('cut', (e) => patch(e as unknown as ClipboardEvent));
}
