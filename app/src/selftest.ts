// Native self-test (NOTWIK_SELFTEST): editor round-trip and storage steps; prints a JSON report and exits.
import { invoke } from '@tauri-apps/api/core';
import { diffHtml, joinNote, sanitizeBody, splitNote } from '@notwik/core';
import { createHugeRte, selectTextIn } from './editor/hugerte-setup';
import { storageSelfTest } from './selftest-storage';

export interface LoadedNote {
  path: string;
  content: string;
  selftestOut: string;
}

export async function runSelfTest(target: HTMLElement, note: LoadedNote): Promise<void> {
  // Any failure ends the run with the error instead of hanging.
  const fail = (e: unknown) => invoke('selftest_finish', { report: `ERROR: ${e instanceof Error ? e.stack ?? e.message : String(e)}`, ok: false });
  window.addEventListener('error', (ev) => { void fail(ev.error ?? ev.message); });
  window.addEventListener('unhandledrejection', (ev) => { void fail(ev.reason); });

  const parts = splitNote(note.content);
  const editor = await createHugeRte(target.appendChild(document.createElement('div')), 700);
  editor.setContent(sanitizeBody(parts.body));
  const out = note.selftestOut;
  const save = async () => {
    await invoke('write_note', { path: out, content: joinNote({ ...parts, body: editor.getContent() }) });
    return splitNote(await invoke<string>('read_note', { path: out }));
  };

  const back1 = await save();
  const headExact = back1.prefix === parts.prefix && back1.suffix === parts.suffix;
  const roundTripDiff = diffHtml(sanitizeBody(parts.body), back1.body);

  selectTextIn(editor, 'EDITME');
  editor.selection.setContent('EDITED');
  const back2 = await save();
  const editDiff = diffHtml(back1.body, back2.body);

  const storage = await storageSelfTest(`${out}.vault-${Date.now()}`);

  const ok = headExact && roundTripDiff.length === 0 && editDiff.length > 0 && editDiff.every((l) => /EDITME|EDITED/.test(l))
    && storage.every((s) => s.ok);
  const report = { ok, userAgent: navigator.userAgent, headExact, roundTripDiff, editDiff, storage };
  await invoke('selftest_finish', { report: JSON.stringify(report, null, 2), ok });
}
