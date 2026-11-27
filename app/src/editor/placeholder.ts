// Placeholder shown instead of a blocked remote image (D11): editor styling only, nothing is added to the note.
import { BLOCKED_PREFIX } from '@notwik/core';
import type { Editor } from 'hugerte';

const SELECTOR = `img[src^="${BLOCKED_PREFIX}"], img[srcset*="${BLOCKED_PREFIX}"]`;

export interface PlaceholderOptions {
  label: string;
  load: () => void;
}

/** A drawn button; a real element in the content could be saved, deleted or copied with the text. */
function picture(label: string): string {
  const text = label.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="90" viewBox="0 0 240 90">'
    + '<g fill="none" stroke="#6b7480" stroke-width="2"><rect x="104" y="12" width="32" height="24" rx="3"/>'
    + '<path d="M108 32l8-9 6 6 4-4 6 7"/><path d="M101 40l38-32"/></g>'
    + '<rect x="30" y="50" width="180" height="28" rx="5" fill="#fff" stroke="#8a94a3"/>'
    + `<text x="120" y="69" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#222">${text}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** scale-down keeps the drawing readable in large boxes and shrinks it into small ones. */
export function placeholderCss(label: string): string {
  return `${SELECTOR} { content: url("${picture(label)}"); object-fit: scale-down; box-sizing: border-box; max-width: 100%;`
    + ' min-width: 32px; min-height: 32px; background: #eef1f4; border: 1px dashed #8a94a3; cursor: pointer; }';
}

export function setupPlaceholder(editor: Editor, options: PlaceholderOptions): void {
  editor.on('click', (e) => {
    const target = e.target as Element;
    if (e.ctrlKey || e.metaKey || !target.matches?.(SELECTOR)) return;
    e.preventDefault();
    options.load();
  });
}
