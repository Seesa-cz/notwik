import { describe, expect, it } from 'vitest';
import {
  DevlogError, addDecision, addTask, appendLog, checkSlug, devSkeleton, parseDecisions, parseTasks, setDecisionStatus, setTaskState,
} from '../src';

const TODAY = '2026-12-06';

describe('devlog TASK', () => {
  const empty = () => devSkeleton('TASK', 'demo', TODAY);

  it('adds tasks with numbered IDs, acceptance criteria and a list', () => {
    const one = addTask(empty(), 'First  thing\nin two lines', ['it works', ' ', 'tests pass']);
    expect(one.id).toBe('T1');
    expect(one.body).toContain('<li>[ ] T1 First thing in two lines<ul><li>AC: it works</li><li>AC: tests pass</li></ul></li>');
    const two = addTask(one.body, 'Second <b>& more</b>');
    expect(two.id).toBe('T2');
    expect(two.body).toContain('[ ] T2 Second &lt;b&gt;&amp; more&lt;/b&gt;');
    expect([...parseTasks(two.body)]).toEqual([['T1', ' '], ['T2', ' ']]);
  });

  it('refuses an empty description', () => {
    expect(() => addTask(empty(), '  ')).toThrow(DevlogError);
  });

  it('changes the state and rebuilds reason and decision links', () => {
    let { body } = addTask(empty(), 'Do it', ['ac one']);
    body = setTaskState(body, 'T1', '~');
    expect(parseTasks(body).get('T1')).toBe('~');
    body = setTaskState(body, 'T1', '!', 'waiting for review');
    expect(body).toContain('[!] T1 Do it — blocked: waiting for review<ul>');
    body = setTaskState(body, 'T1', 'x', undefined, 'D3');
    expect(body).toContain('[x] T1 Do it → D3<ul>');
    expect(body).not.toContain('blocked');
    body = setTaskState(body, 'T1', 'x', undefined, 'D4');
    expect(body).toContain('[x] T1 Do it → D3, D4');
    body = setTaskState(body, 'T1', 'x', undefined, 'D4');
    expect(body).toContain('[x] T1 Do it → D3, D4<');
    body = setTaskState(body, 'T1', '-', 'not needed');
    expect(body).toContain('[-] T1 Do it — cancelled: not needed → D3, D4');
    expect(body).toContain('<li>AC: ac one</li>');
  });

  it('keeps links and code inside the description of a task', () => {
    const body = '<h1>Tasks — x</h1><ul><li>[ ] T7 Read <a href="a.html">the plan</a> and <code>run.sh</code> → D1\n<ul><li>AC: done</li></ul></li></ul>';
    const next = setTaskState(body, 'T7', 'x', undefined, 'D2');
    expect(next).toContain('<li>[x] T7 Read <a href="a.html">the plan</a> and <code>run.sh</code> → D1, D2<ul><li>AC: done</li></ul></li>');
    const blocked = setTaskState(body, 'T7', '!', 'why');
    expect(blocked).toContain('<code>run.sh</code> — blocked: why → D1<ul>');
  });

  it('checks the arguments like Mimir does', () => {
    const { body } = addTask(empty(), 'x');
    const bad = (fn: () => unknown, message: RegExp) => expect(fn).toThrow(message);
    bad(() => setTaskState(body, 'T1', '?'), /Invalid state/);
    bad(() => setTaskState(body, 'T1', '!'), /requires reason/);
    bad(() => setTaskState(body, 'T1', '-'), /requires reason or decision/);
    bad(() => setTaskState(body, 'T1', 'x', 'why'), /only allowed/);
    bad(() => setTaskState(body, 'T1', 'x', undefined, 'X1'), /Invalid decision ID/);
    bad(() => setTaskState(body, 'T9', 'x'), /Task T9 not found/);
  });

  it('refuses a note with a duplicate ID', () => {
    const body = '<ul><li>[ ] T1 a</li><li>[x] T1 b</li></ul>';
    expect(() => parseTasks(body)).toThrow(/Duplicate task ID T1/);
  });

  it('numbers after the highest ID, not the count', () => {
    expect(addTask('<ul><li>[x] T5 a</li></ul>', 'b').id).toBe('T6');
  });
});

describe('devlog PROGRESS', () => {
  const empty = () => devSkeleton('PROGRESS', 'demo', TODAY);

  it('adds a date heading and a table, then rows under the same date', () => {
    const one = appendLog(empty(), TODAY, ['T1'], 'did a | pipe', 'file.ts: change; `abc1234`');
    expect(one).toContain('<h2>2026-12-06</h2>');
    expect(one).toContain('<th>Task</th><th>Summary</th><th>Implementation</th>');
    expect(one).toContain('<td>T1</td><td>did a | pipe</td><td>file.ts: change; `abc1234`</td>');
    const two = appendLog(one, TODAY, ['T2', 'T3'], 'again', 'x');
    expect(two.match(/<h2>/g)).toHaveLength(1);
    expect(two.match(/<table>/g)).toHaveLength(1);
    expect(two).toContain('<td>T2, T3</td>');
    expect(two.indexOf('<td>T1</td>')).toBeLessThan(two.indexOf('<td>T2, T3</td>'));
  });

  it('a new day gets a new heading and table, in order', () => {
    const one = appendLog(empty(), '2026-12-05', ['T1'], 'a', 'b');
    const two = appendLog(one, TODAY, ['T2'], 'c', 'd');
    expect(two.match(/<h2>/g)).toHaveLength(2);
    expect(two.indexOf('2026-12-05')).toBeLessThan(two.indexOf('2026-12-06'));
  });

  it('checks the arguments', () => {
    expect(() => appendLog(empty(), TODAY, [], 's', 'i')).toThrow(/at least one/);
    expect(() => appendLog(empty(), TODAY, ['X'], 's', 'i')).toThrow(/Invalid task ID/);
    expect(() => appendLog(empty(), TODAY, ['T1'], ' ', 'i')).toThrow(/required/);
  });
});

describe('devlog DECISIONS', () => {
  const empty = () => devSkeleton('DECISIONS', 'demo', TODAY);
  const full = { title: 'Use X', context: 'We need Y.', decision: 'Use X.', rejected: ['A — why not', 'B — slow'], consequences: 'More work.', tasks: ['T1', 'T2'] };

  it('adds a decision with all fields and allocates the ID', () => {
    const one = addDecision(empty(), TODAY, full);
    expect(one.id).toBe('D1');
    expect(one.body).toContain('<h2>D1 — 2026-12-06 — Use X  [accepted]</h2>');
    expect(one.body).toContain('<p><strong>Context:</strong> We need Y.</p>');
    expect(one.body).toContain('<p><strong>Rejected:</strong></p>\n<ul><li>A — why not</li><li>B — slow</li></ul>');
    expect(one.body).toContain('<p><strong>Tasks:</strong> T1, T2</p>');
    const two = addDecision(one.body, TODAY, { title: 'Tried Z', context: 'c', decision: 'd', status: 'rejected' });
    expect(two.id).toBe('D2');
    expect([...parseDecisions(two.body)]).toEqual([['D1', 'accepted'], ['D2', 'rejected']]);
    expect(two.body).not.toContain('Rejected:</strong></p>\n<ul></ul>');
  });

  it('changes the status in place and keeps the rest', () => {
    const one = addDecision(empty(), TODAY, full);
    const next = setDecisionStatus(one.body, 'D1', 'superseded by D5');
    expect(next).toContain('<h2>D1 — 2026-12-06 — Use X  [superseded by D5]</h2>');
    expect(next).toContain('Consequences:');
    expect(parseDecisions(next).get('D1')).toBe('superseded by D5');
  });

  it('checks the arguments', () => {
    const body = addDecision(empty(), TODAY, full).body;
    expect(() => setDecisionStatus(body, 'D1', 'maybe')).toThrow(/Invalid status/);
    expect(() => setDecisionStatus(body, 'D1', 'superseded by D1')).toThrow(/itself/);
    expect(() => setDecisionStatus(body, 'D9', 'accepted')).toThrow(/not found/);
    expect(() => addDecision(body, TODAY, { ...full, status: 'superseded by D1' })).toThrow(/cannot start/);
    expect(() => addDecision(body, TODAY, { ...full, title: ' ' })).toThrow(/required/);
    expect(() => addDecision(body, TODAY, { ...full, tasks: ['x'] })).toThrow(/Invalid task ID/);
  });
});

describe('devlog helpers', () => {
  it('checks the project slug', () => {
    expect(() => checkSlug('notwik')).not.toThrow();
    expect(() => checkSlug('my.proj_2')).not.toThrow();
    for (const bad of ['', 'Notwik', '../x', 'a/b', '-x']) expect(() => checkSlug(bad)).toThrow(/Invalid project slug/);
  });

  it('skeletons carry the title and the STATUS sections', () => {
    expect(devSkeleton('TASK', 'a<b', TODAY)).toBe('<h1>Tasks — a&lt;b</h1>\n');
    expect(devSkeleton('STATUS', 'demo', TODAY)).toContain('<p><em>Updated: 2026-12-06</em></p>');
    expect(devSkeleton('STATUS', 'demo', TODAY)).toContain('<h2>Next step</h2>');
  });
});
