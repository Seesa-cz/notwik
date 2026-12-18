// Test page: the app's editor and note adapter without Tauri, exposed on window for Playwright.
import { addDecision, addTask, appendLog, canonical, devSkeleton, diffHtml, joinNote, parseDecisions, parseTasks, sanitizeBody, setDecisionStatus, setTaskState, splitNote } from '@notwik/core';
import pasteFragment from '../../packages/core/test/fixtures/paste-fragment.html?raw';
import sample from '../../packages/core/test/fixtures/sample-note.html?raw';
import { loadLanguage } from '../src/i18n';
import { createHugeRte, selectTextIn } from '../src/editor/hugerte-setup';
import { insertLink } from '../src/editor/links';
import { NoteEditor } from '../src/editor/note-editor';
import { applyTheme, darkTheme } from '../src/theme';

// The editor tests look for the English toolbar texts.
await loadLanguage('en');

// Served by the test through request routing.
const note = new NoteEditor(() => {}, 'https://docroot.test/');
const stored: { name: string; type: string; size: number }[] = [];
const reads: string[] = [];
const followed: string[] = [];
const editor = await createHugeRte(document.querySelector<HTMLElement>('#editor')!, {
  paste: (html) => note.paste(html),
  images: { save: async (file) => { stored.push({ name: file.name, type: file.type, size: file.size }); return `n.assets/${file.name}`; }, read: async (uri) => { reads.push(uri); return new File(['f'], uri.slice(uri.lastIndexOf('/') + 1), { type: 'image/png' }); } },
  placeholder: { label: 'Load remote content', load: () => note.allowRemote() },
  links: { insertLabel: 'Link to note', insert: () => insertLink(editor, 'a%20b.html', 'A <b>'), follow: (href) => followed.push(href) },
});
note.attach(editor);

const harness = {
  note,
  editor,
  sample,
  followed,
  stored,
  reads,
  /** Pastes or drops synthetic files on the editor body, like the clipboard or a file manager would. */
  sendFiles(kind: 'paste' | 'drop', files: { name: string; type: string; text: string }[]) {
    const data = new DataTransfer();
    for (const f of files) data.items.add(new File([f.text], f.name, { type: f.type }));
    const init = { bubbles: true, cancelable: true };
    const event = kind === 'paste' ? new ClipboardEvent('paste', { ...init, clipboardData: data }) : new DragEvent('drop', { ...init, dataTransfer: data });
    editor.getBody().dispatchEvent(event);
  },
  pasteFragment,
  applyTheme,
  darkTheme,
  canonical,
  diffHtml,
  devlog: { addDecision, addTask, appendLog, devSkeleton, parseDecisions, parseTasks, setDecisionStatus, setTaskState },
  joinNote,
  splitNote,
  sanitizeBody,
  select: (text: string) => selectTextIn(editor, text),
  paste: (html: string) => editor.execCommand('mceInsertClipboardContent', false, { html }),
};

export type Harness = typeof harness;
declare global { interface Window { harness?: Harness } }
window.harness = harness;
