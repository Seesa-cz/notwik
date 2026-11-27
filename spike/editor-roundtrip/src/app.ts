// Tauri app frontend: open a note file, edit its body in HugeRTE, save with byte-exact head; optional self-test mode.
import { invoke } from '@tauri-apps/api/core';
import { joinNote, splitNote } from './note';
import { sanitizeBody } from './sanitize';
import { diffHtml } from './normalize';
import { createHugeRte, selectTextIn } from './hugerte-setup';

interface LoadedNote {
  path: string;
  content: string;
  selftestOut: string | null;
}

const status = document.querySelector<HTMLElement>('#status')!;

// Any startup failure ends a self-test run with the error instead of hanging.
const fail = (e: unknown) => invoke('selftest_finish', { report: `ERROR: ${e instanceof Error ? e.stack ?? e.message : String(e)}`, ok: false });
window.addEventListener('error', (ev) => { void fail(ev.error ?? ev.message); });
window.addEventListener('unhandledrejection', (ev) => { void fail(ev.reason); });
const note = await invoke<LoadedNote>('load_note');
const parts = splitNote(note.content);
const editor = await createHugeRte(document.querySelector<HTMLElement>('#editor')!, window.innerHeight - 60);
editor.setContent(sanitizeBody(parts.body));

async function save(path: string): Promise<string> {
  const content = joinNote({ ...parts, body: editor.getContent() });
  await invoke('write_note', { path, content });
  return content;
}

async function selfTest(out: string): Promise<void> {
  const back1 = splitNote(await (async () => { await save(out); return invoke<string>('read_note', { path: out }); })());
  const headExact = back1.prefix === parts.prefix && back1.suffix === parts.suffix;
  const roundTripDiff = diffHtml(sanitizeBody(parts.body), back1.body);

  selectTextIn(editor, 'EDITME');
  editor.selection.setContent('EDITED');
  const back2 = splitNote(await save(out));
  const editDiff = diffHtml(back1.body, back2.body);

  const ok = headExact && roundTripDiff.length === 0 && editDiff.length > 0 && editDiff.every((l) => /EDITME|EDITED/.test(l));
  const report = { ok, userAgent: navigator.userAgent, headExact, roundTripDiff, editDiff };
  await invoke('selftest_finish', { report: JSON.stringify(report, null, 2), ok });
}

if (note.selftestOut) {
  await selfTest(note.selftestOut);
} else {
  status.textContent = note.path;
  const doSave = async () => {
    await save(note.path);
    status.textContent = `${note.path} — saved ${new Date().toLocaleTimeString()}`;
  };
  document.querySelector('#save')!.addEventListener('click', doSave);
  editor.addShortcut('ctrl+s', 'Save', doSave);
}
