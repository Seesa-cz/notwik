import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { UsageLog, loggedArgs } from '../src/usage-log';

let dir: string;
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'notwik-usage-')); });
afterAll(() => rm(dir, { recursive: true, force: true }));

const lines = async (path: string) => (await readFile(path, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));

it('a call is one JSON line with time, machine, client, tool, arguments, a short answer and the top hits', async () => {
  const path = join(dir, 'sub', 'u.jsonl');
  const log = new UsageLog(path, 1e6, 5, () => new Date('2026-12-06T20:10:01+01:00'));
  const hits = Array.from({ length: 7 }, (_, i) => ({ path: `n${i}.html`, title: 't', score: 1 - i / 10 }));
  log.record({ tool: 'notwik_search', args: { query: 'needle', tags: undefined, mode: 'hybrid' }, ms: 12.34, answer: 'x'.repeat(1000), value: { hits }, client: 'claude-code/2' });
  const [line] = await lines(path);
  expect(line).toMatchObject({ client: 'claude-code/2', tool: 'notwik_search', args: { query: 'needle', mode: 'hybrid' }, duration_ms: 12.3, response_chars: 1000, results_n: 7 });
  expect(line.ts).toMatch(/^2026-12-06T\d\d:10:01[+-]\d\d:\d\d$/);
  expect(line.machine).toBeTruthy();
  expect(line.response).toHaveLength(300);
  expect(line.top).toHaveLength(5);
  expect(line.top[0]).toEqual({ path: 'n0.html', score: 1 });
  expect('tags' in line.args).toBe(false);
});

it('an error is logged with its message', async () => {
  const path = join(dir, 'e.jsonl');
  new UsageLog(path).record({ tool: 'notwik_read', args: { path: '../x.html' }, ms: 1, answer: 'bad path', error: 'bad path' });
  expect((await lines(path))[0]).toMatchObject({ tool: 'notwik_read', error: 'bad path', response: 'bad path' });
});

it('a long text argument is logged as its length only', () => {
  expect(loggedArgs({ path: 'a.html', body: 'y'.repeat(500), short: 'ok' })).toEqual({ path: 'a.html', body_chars: 500, short: 'ok' });
});

it('the file rotates at the size limit and keeps a number of backups', async () => {
  const path = join(dir, 'r.jsonl');
  const log = new UsageLog(path, 300, 2);
  for (let i = 0; i < 12; i++) log.record({ tool: 'notwik_status', args: { i }, ms: 0, answer: 'z'.repeat(60) });
  expect(existsSync(`${path}.1`)).toBe(true);
  expect(existsSync(`${path}.2`)).toBe(true);
  expect(existsSync(`${path}.3`)).toBe(false);
  expect((await lines(path)).length).toBeGreaterThan(0);
});

it('a log that cannot be written does not throw', async () => {
  const blocked = join(dir, 'file');
  await writeFile(blocked, 'x');
  const log = new UsageLog(join(blocked, 'u.jsonl'));
  expect(() => log.record({ tool: 'notwik_status', args: {}, ms: 0, answer: '{}' })).not.toThrow();
});
