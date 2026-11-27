// Candidate B: HugeRTE (TinyMCE 6 fork) on the browser test page.
import { initialBody, register } from './harness';
import { sanitizeBody } from './sanitize';
import { createHugeRte, selectTextIn } from './hugerte-setup';

const editor = await createHugeRte(document.querySelector<HTMLElement>('#editor')!);
editor.setContent(initialBody());

register({
  name: 'hugerte',
  getBody: () => editor.getContent(),
  setBody: (html) => { editor.setContent(sanitizeBody(html)); },
  selectText: (text) => selectTextIn(editor, text),
  paste: (html) => {
    editor.focus();
    editor.selection.select(editor.getBody(), true);
    editor.selection.collapse(false);
    editor.execCommand('mceInsertClipboardContent', false, { html });
  },
});
