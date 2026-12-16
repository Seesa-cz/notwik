import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NodeStorage } from '../src/node-storage';
import type { SemanticIndex } from '@notwik/core';
import { NotwikTools } from '../src/tools';

const note = (title: string, tags: string, body: string) =>
  `<!DOCTYPE html>\n<html><head><title>${title}</title><meta name="keywords" content="${tags}"></head>\n<body>${body}</body></html>\n`;

let root: string;
let tools: NotwikTools;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'notwik-mcp-browse-'));
  await mkdir(join(root, 'proj', 'dev'), { recursive: true });
  await mkdir(join(root, 'knowledge'));
  await writeFile(join(root, 'proj', 'dev', 'PROGRESS.html'), note('Progress', 'dev-history, proj', Array.from({ length: 10 }, (_, i) => `<p>row ${i + 1} cache</p>`).join('\n')));
  await writeFile(join(root, 'proj', 'Plan.html'), note('Plan', 'proj', '<p>cache plan</p>'));
  await writeFile(join(root, 'knowledge', 'Cache.html'), note('Cache note', 'Gotcha, reference', '<p>about cache</p>'));
  tools = new NotwikTools(new NodeStorage(root));
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('NotwikTools read in parts', () => {
  it('reads only the body of the note by default and reports its line count', async () => {
    const r = await tools.read('proj/dev/PROGRESS.html');
    expect(r.content).toContain('row 1 cache');
    expect(r.content).toContain('row 10 cache');
    expect(r.content).not.toContain('<!DOCTYPE');
    expect(r.content).not.toContain('<head>');
    expect([r.from_line, r.to_line, r.total_lines]).toEqual([1, 10, 10]);
    expect(r.total_lines).toBe(r.content.split('\n').length);
  });

  it('offset and limit pick body lines (1-based); a negative offset counts from the end', async () => {
    const whole = (await tools.read('proj/dev/PROGRESS.html')).content.split('\n');
    const part = await tools.read('proj/dev/PROGRESS.html', 3, 2);
    expect(part.content).toBe(`${whole[2]}\n${whole[3]}\n`);
    expect([part.from_line, part.to_line]).toEqual([3, 4]);
    const tail = await tools.read('proj/dev/PROGRESS.html', -3);
    expect(tail.content).toBe(`${whole[whole.length - 3]}\n${whole[whole.length - 2]}\n${whole[whole.length - 1]}\n`);
    expect(tail.to_line).toBe(tail.total_lines);
    expect(tail.title).toBe('Progress');
  });

  it('an offset beyond the end gives nothing; a limit past the end stops at it', async () => {
    const beyond = await tools.read('proj/dev/PROGRESS.html', 999);
    expect([beyond.content, beyond.from_line]).toEqual(['', 0]);
    const all = await tools.read('proj/dev/PROGRESS.html', 1, 999);
    expect(all.to_line).toBe(all.total_lines);
    expect((await tools.read('proj/dev/PROGRESS.html', 2, 0)).content).toBe('');
  });
});

describe('NotwikTools search filters', () => {
  it('limits a search to a folder', async () => {
    expect((await tools.search('cache')).map((h) => h.path).sort()).toEqual(['knowledge/Cache.html', 'proj/Plan.html', 'proj/dev/PROGRESS.html']);
    expect((await tools.search('cache', [], 'fulltext', 'proj')).map((h) => h.path).sort()).toEqual(['proj/Plan.html', 'proj/dev/PROGRESS.html']);
    expect((await tools.search('cache', [], 'fulltext', 'proj/dev')).map((h) => h.path)).toEqual(['proj/dev/PROGRESS.html']);
    expect(await tools.search('cache', [], 'fulltext', 'pro')).toEqual([]);
  });

  it('k caps the hits', async () => {
    expect(await tools.search('cache', [], 'fulltext', undefined, 2)).toHaveLength(2);
  });

  it('without a query the notes matching tags (or/and) and category are listed', async () => {
    expect((await tools.search('', ['proj'])).map((h) => h.path).sort()).toEqual(['proj/Plan.html', 'proj/dev/PROGRESS.html']);
    expect((await tools.search('', ['proj', 'dev-history'])).map((h) => h.path).sort()).toEqual(['proj/Plan.html', 'proj/dev/PROGRESS.html']);
    expect((await tools.search('', ['proj', 'dev-history'], 'fulltext', undefined, 20, 'and')).map((h) => h.path)).toEqual(['proj/dev/PROGRESS.html']);
    expect((await tools.search(undefined, ['proj'], 'fulltext', 'proj/dev')).map((h) => h.path)).toEqual(['proj/dev/PROGRESS.html']);
    expect((await tools.search('', [], 'fulltext', 'knowledge')).map((h) => h.path)).toEqual(['knowledge/Cache.html']);
  });

  it('a semantic search passes the category, tag_mode and k on, and needs a query', async () => {
    const seen: unknown[] = [];
    const semantic: SemanticIndex = {
      available: async () => true, sync: async () => ({ stale: [], removed: 0 }), upsert: async () => {}, remove: async () => {},
      search: async (_q, o) => { seen.push(o); return []; },
    };
    const sem = new NotwikTools(new NodeStorage(root), semantic);
    await sem.search('cache', ['proj'], 'hybrid', 'proj/dev', 5, 'and');
    expect(seen[0]).toMatchObject({ mode: 'hybrid', tags: ['proj'], tag_mode: 'and', folder: 'proj/dev', k: 5 });
    await expect(sem.search('', [], 'semantic')).rejects.toThrow(/needs a query/);
  });
});

describe('NotwikTools tags and reindex', () => {
  it('counts the tags, spellings differing in case count together', async () => {
    expect(await tools.tags()).toEqual([
      { tag: 'dev-history', count: 1 }, { tag: 'Gotcha', count: 1 }, { tag: 'proj', count: 2 }, { tag: 'reference', count: 1 },
    ]);
  });

  it('reindex builds the index again and reports the notes', async () => {
    expect(await tools.reindex()).toEqual({ notes: 3 });
    expect((await tools.search('cache')).length).toBe(3);
    tools.stop();
  });
});
