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

  const violations: string[] = [];
  const record = (e: SecurityPolicyViolationEvent) => violations.push(`${e.violatedDirective} ${e.blockedURI}`);
  document.addEventListener('securitypolicyviolation', record);

  const parts = splitNote(note.content);
  const editor = await createHugeRte(target.appendChild(document.createElement('div')));
  editor.getDoc().addEventListener('securitypolicyviolation', record);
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

  const storage = await storageSelfTest(`${out}.docroot-${Date.now()}`);

  // The app and the editor must work without violating the CSP, and the CSP must be in force in the editor.
  const unexpected = violations.splice(0);
  const doc = editor.getDoc();
  const sheet = doc.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = 'https://example.invalid/remote.css';
  doc.head.appendChild(sheet);
  const script = doc.createElement('script');
  script.textContent = 'parent.__notwikInlineRan = true';
  doc.body.appendChild(script);
  await new Promise((r) => setTimeout(r, 500));
  const csp = {
    unexpected,
    remoteStylesheetBlocked: violations.some((v) => v.startsWith('style-src') && v.includes('example.invalid')),
    inlineScriptBlocked: !('__notwikInlineRan' in window),
  };

  const ok = csp.unexpected.length === 0 && csp.remoteStylesheetBlocked && csp.inlineScriptBlocked && headExact && roundTripDiff.length === 0 && editDiff.length > 0 && editDiff.every((l) => /EDITME|EDITED/.test(l))
    && storage.every((s) => s.ok);
  const report = { ok, userAgent: navigator.userAgent, csp, headExact, roundTripDiff, editDiff, storage };
  await invoke('selftest_finish', { report: JSON.stringify(report, null, 2), ok });
}
