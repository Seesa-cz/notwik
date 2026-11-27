// Test page: the app's editor and note adapter without Tauri, exposed on window for Playwright.
import { canonical, diffHtml, joinNote, sanitizeBody, splitNote } from '@notwik/core';
import pasteFragment from '../../packages/core/test/fixtures/paste-fragment.html?raw';
import sample from '../../packages/core/test/fixtures/sample-note.html?raw';
import { createHugeRte, selectTextIn } from '../src/editor/hugerte-setup';
import { NoteEditor } from '../src/editor/note-editor';

const note = new NoteEditor(() => {});
const editor = await createHugeRte(document.querySelector<HTMLElement>('#editor')!, { paste: (html) => note.paste(html) });
note.attach(editor);

const harness = {
  note,
  editor,
  sample,
  pasteFragment,
  canonical,
  diffHtml,
  joinNote,
  splitNote,
  sanitizeBody,
  select: (text: string) => selectTextIn(editor, text),
  paste: (html: string) => editor.execCommand('mceInsertClipboardContent', false, { html }),
};

export type Harness = typeof harness;
declare global { interface Window { harness?: Harness } }
window.harness = harness;
