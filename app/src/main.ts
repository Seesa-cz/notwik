// notwik app entry: open the note given on the command line, edit its body in HugeRTE, save with byte-exact head; self-test mode.
import { invoke } from '@tauri-apps/api/core';
import { diffHtml, joinNote, sanitizeBody, splitNote } from '@notwik/core';
import { createHugeRte, selectTextIn } from './editor/hugerte-setup';
import { storageSelfTest } from './selftest-storage';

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

  const storage = await storageSelfTest(`${out}.vault-${Date.now()}`);

  const ok = headExact && roundTripDiff.length === 0 && editDiff.length > 0 && editDiff.every((l) => /EDITME|EDITED/.test(l))
    && storage.every((s) => s.ok);
  const report = { ok, userAgent: navigator.userAgent, headExact, roundTripDiff, editDiff, storage };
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
