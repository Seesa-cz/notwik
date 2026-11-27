// Common test surface exposed on window for both editor candidates (driven by Playwright).
import sampleNote from '../fixtures/sample-note.html?raw';
import pasteFragment from '../fixtures/paste-fragment.html?raw';
import { splitNote } from './note';
import { sanitizeBody } from './sanitize';
import { canonical, diffHtml } from './normalize';

export interface SpikeEditor {
  name: string;
  getBody(): string;
  setBody(html: string): void;
  /** Select the first occurrence of text inside the editable area and focus the editor. */
  selectText(text: string): void;
  /** Paste HTML through the editor's own paste pipeline. */
  paste(html: string): void;
}

declare global {
  interface Window {
    spike?: SpikeEditor;
    spikeReady?: boolean;
    spikeUtil: typeof util;
  }
}

const util = {
  sampleBody: () => splitNote(sampleNote).body,
  pasteFragment: () => pasteFragment,
  sanitize: sanitizeBody,
  canonical,
  diffHtml,
};

window.spikeUtil = util;

export function register(editor: SpikeEditor): void {
  window.spike = editor;
  window.spikeReady = true;
}

export function initialBody(): string {
  return sanitizeBody(util.sampleBody());
}
