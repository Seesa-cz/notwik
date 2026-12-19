import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { NodeStorage } from '../src/node-storage';
import { NotwikTools } from '../src/tools';

const roots: string[] = [];
let root: string;
let tools: NotwikTools;
const file = (name: string) => readFile(join(root, 'projects', 'demo', 'dev', `${name}.html`), 'utf8');

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'notwik-mcp-dev-'));
  roots.push(root);
  tools = new NotwikTools(new NodeStorage(root));
});
afterAll(async () => { for (const r of roots) await rm(r, { recursive: true, force: true }); });

describe('dev history tools', () => {
  it('the first call creates the four notes with tags, skeleton and category descriptions without overwriting custom ones', async () => {
    await tools.setCategory('projects/demo', 'Custom demo project description');
    const r = await tools.devTask('demo', { description: 'First', ac: ['works'] });
    expect(r).toEqual({ path: 'projects/demo/dev/TASK.html', id: 'T1' });
    for (const kind of ['STATUS', 'TASK', 'PROGRESS', 'DECISIONS']) await expect(stat(join(root, 'projects', 'demo', 'dev', `${kind}.html`))).resolves.toBeTruthy();
    const task = await file('TASK');
    expect(task).toContain('<title>Tasks — demo</title>');
    expect(task).toContain('content="dev-history, demo"');
    expect(task).toContain('<li>[ ] T1 First<ul><li>AC: works</li></ul></li>');
    expect(await file('STATUS')).toContain('<h2>Next step</h2>');
    expect((await tools.read('projects/demo/dev/TASK.html')).tags).toEqual(['dev-history', 'demo']);

    const cats = await tools.categories('projects');
    expect(cats.find((c) => c.category === 'projects')?.description).toMatch(/Software and technical projects/);
    expect(cats.find((c) => c.category === 'projects/demo')?.description).toBe('Custom demo project description');
    expect(cats.find((c) => c.category === 'projects/demo/dev')?.description).toMatch(/Project demo: dev history/);
    // Creating a project knowledge note immediately succeeds because projects/<slug> is described.
    const fresh = await tools.devTask('other', { description: 'Init' });
    expect(fresh.path).toBe('projects/other/dev/TASK.html');
    const created = await tools.create('projects/other', 'Architecture', '<p>Overview</p>');
    expect(created.path).toBe('projects/other/Architecture.html');
  });

  it('runs the whole cycle: task, state, log, decision, status', async () => {
    await tools.devTask('demo', { description: 'Build it' });
    const dec = await tools.devDecision('demo', { title: 'Use X', context: 'c', decision: 'd', rejected: ['Y — slow'], tasks: ['T1'] });
    expect(dec.id).toBe('D1');
    expect(await tools.devTask('demo', { id: 'T1', state: 'x', decision: 'D1' })).toMatchObject({ id: 'T1', state: 'x' });
    expect(await tools.devLog('demo', ['T1'], 'Built.', 'a.ts: new; `abc1234` → D1')).toEqual({ path: 'projects/demo/dev/PROGRESS.html', tasks: ['T1'] });
    await tools.devDecision('demo', { id: 'D1', status: 'superseded by D2' });
    expect(await file('TASK')).toContain('[x] T1 Build it → D1');
    expect(await file('PROGRESS')).toContain('<td>T1</td><td>Built.</td><td>a.ts: new; `abc1234` → D1</td>');
    expect(await file('DECISIONS')).toContain('<h2>D1 — ');
    expect(await file('DECISIONS')).toContain('[superseded by D2]</h2>');
    expect((await tools.search('Built', ['dev-history'])).map((h) => h.path)).toEqual(['projects/demo/dev/PROGRESS.html']);
  });

  it('reports errors as errors: unknown tasks, bad state, a new task with a state, an invalid slug', async () => {
    await tools.devTask('demo', { description: 'A' });
    await expect(tools.devLog('demo', ['T9'], 's', 'i')).rejects.toThrow(/unknown task\(s\) T9/);
    await expect(tools.devTask('demo', { id: 'T1' })).rejects.toThrow(/state is required/);
    await expect(tools.devTask('demo', { id: 'T1', state: '!' })).rejects.toThrow(/requires reason/);
    await expect(tools.devTask('demo', { description: 'B', state: 'x' })).rejects.toThrow(/starts as/);
    await expect(tools.devTask('../evil', { description: 'x' })).rejects.toThrow(/Invalid project slug/);
    await expect(tools.devDecision('demo', { title: 'only title' })).rejects.toThrow(/required/);
  });

  it('a log call does not rewrite TASK, and parallel calls get different IDs', async () => {
    await tools.devTask('demo', { description: 'A' });
    const before = await file('TASK');
    await tools.devLog('demo', ['T1'], 's', 'i');
    expect(await file('TASK')).toBe(before);
    const ids = await Promise.all([1, 2, 3, 4].map((i) => tools.devTask('demo', { description: `P${i}` })));
    expect(new Set(ids.map((r) => r.id)).size).toBe(4);
    expect(ids.map((r) => r.id).sort()).toEqual(['T2', 'T3', 'T4', 'T5']);
  });

  it('with a write folder the notes live below it, like Mimir\'s write_dir (D56)', async () => {
    const below = new NotwikTools(new NodeStorage(root), undefined, { writeDir: 'mimir-kb' });
    const r = await below.devTask('demo', { description: 'x' });
    expect(r).toEqual({ path: 'mimir-kb/projects/demo/dev/TASK.html', id: 'T1' });
    expect((await below.devLog('demo', ['T1'], 's', 'i')).path).toBe('mimir-kb/projects/demo/dev/PROGRESS.html');
    await expect(stat(join(root, 'mimir-kb', 'projects', 'demo', 'dev', 'DECISIONS.html'))).resolves.toBeTruthy();
    await expect(stat(join(root, 'projects'))).rejects.toThrow();
    await expect(below.devTask('../x', { description: 'x' })).rejects.toThrow(/Invalid project slug/);
  });

  it('keeps hand edits made in an editor (extra elements, spacing)', async () => {
    await tools.devTask('demo', { description: 'A' });
    const path = join(root, 'projects', 'demo', 'dev', 'TASK.html');
    const edited = (await readFile(path, 'utf8')).replace('<ul>', '<p>My own intro</p>\n<ul>\n  ');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path, edited);
    await tools.devTask('demo', { description: 'B' });
    const next = await file('TASK');
    expect(next).toContain('<p>My own intro</p>');
    expect(next).toContain('[ ] T2 B');
  });
});
