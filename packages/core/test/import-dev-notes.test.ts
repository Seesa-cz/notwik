import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { addTask, parseDecisions, parseTasks, setTaskState, splitNote } from '../src';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const FM = '---\nauthor: mimir\ncreated: "2026-11-27"\ntags:\n- dev-history\n- demo\n---\n\n';

function convert(files: Record<string, string>): (rel: string) => string {
  const src = mkdtempSync(join(tmpdir(), 'notwik-imp-src-'));
  const dest = mkdtempSync(join(tmpdir(), 'notwik-imp-dst-'));
  dirs.push(src, dest);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(src, rel, '..'), { recursive: true });
    writeFileSync(join(src, rel), text);
  }
  execFileSync(process.execPath, [join(import.meta.dirname, '..', '..', '..', 'scripts', 'obsidian-to-notwik.mjs'), src, dest, '.'], { stdio: 'ignore' });
  return (rel) => readFileSync(join(dest, rel), 'utf8');
}

it('dev history notes keep task states as text and stay readable by the dev tools', () => {
  const out = convert({
    'kb/projects/demo/dev/TASK.md': `${FM}# Tasks — demo\n\n- [x] T1 Create README.md and <slug> folder → D1\n  - AC: README.md exists\n- [~] T2 Run run.sh\n- [!] T3 Wait — blocked: review\n- [-] T4 Drop it → D2\n- [ ] T5 Later\n`,
    'kb/projects/demo/dev/DECISIONS.md': `${FM}# Decisions — demo\n\n## D1 — 2026-11-27 — Use <X>  [accepted]\nContext:   We need Y.\nDecision:  Use X.\nRejected:\n  - A — slow\nConsequences: More work.\nTasks: T1\n\n## D2 — 2026-11-28 — Tried Q  [rejected]\nContext: c\nDecision: d\n`,
    'kb/projects/demo/dev/PROGRESS.md': `${FM}# Progress — demo\n\n## 2026-11-27\n| Task | Summary | Implementation |\n|------|---------|----------------|\n| T1, T2 | Did a \\| pipe | file.ts: change; \`abc1234\` → D1 |\n| T3 | Second | x |\n`,
    'kb/other/Note.md': '# Note\n\n- [x] done\n- [ ] open\n\nSee README.md here.\n',
  });
  const body = (rel: string) => splitNote(out(rel)).body;

  const task = body('kb/projects/demo/dev/TASK.html');
  expect([...parseTasks(task)]).toEqual([['T1', 'x'], ['T2', '~'], ['T3', '!'], ['T4', '-'], ['T5', ' ']]);
  expect(task).not.toContain('<input');
  expect(task).not.toContain('<a ');
  expect(task).toContain('&lt;slug&gt;');
  expect(task).toContain('<li>AC: README.md exists</li>');
  // The tools can go on with the converted note.
  expect(parseTasks(setTaskState(task, 'T2', 'x', undefined, 'D3')).get('T2')).toBe('x');
  expect(addTask(task, 'Next').id).toBe('T6');

  const decisions = body('kb/projects/demo/dev/DECISIONS.html');
  expect([...parseDecisions(decisions)]).toEqual([['D1', 'accepted'], ['D2', 'rejected']]);
  expect(decisions).toContain('<p><strong>Context:</strong> We need Y.</p>');
  expect(decisions).toContain('<p><strong>Decision:</strong> Use X.</p>');
  expect(decisions).toContain('<li>A — slow</li>');
  expect(decisions).toContain('<p><strong>Tasks:</strong> T1</p>');

  const progress = body('kb/projects/demo/dev/PROGRESS.html');
  expect(progress).toContain('<h2>2026-11-27</h2>');
  expect(progress).toContain('<td>T1, T2</td>');
  expect(progress).toContain('<td>Did a | pipe</td>');

  // Other notes still get the generic conversion: checkboxes and links.
  const other = body('kb/other/Note.html');
  expect(other).toContain('<input type="checkbox" checked>');
  expect(other).toContain('<a href="http://README.md">');
});

it('Mimir category usage texts become folder descriptions', () => {
  const out = convert({
    'kb/projects/.mimir.yaml': "usage: 'Per-project documents: stack,\n  modules and decisions.'\nsearch_weight: 0.5\n",
    'kb/projects/x/.mimir.yaml': 'search_weight: 0.5\n',
    'kb/projects/x/Note.md': '# Note\n',
  });
  expect(out('kb/projects/.notwik-folder.yaml')).toBe('description: "Per-project documents: stack, modules and decisions."\n');
  expect(() => out('kb/projects/x/.notwik-folder.yaml')).toThrow();
  expect(() => out('kb/projects/.mimir.yaml')).toThrow();
});
