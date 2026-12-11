import { describe, expect, it } from 'vitest';
import { listTrash, moveToTrash, purgeTrash, restoreFromTrash, withoutTrash } from '../src';
import { MemoryStorage } from './memory-storage';

const at = new Date(2026, 11, 11, 15, 30, 12, 42);

describe('trash', () => {
  it('moves a note with its assets into one item with a manifest and lists it with its size', async () => {
    const s = new MemoryStorage({ 'w/A.html': 'note', 'w/A.assets/p.png': 'png!', 'B.html': 'b' });
    const to = await moveToTrash(s, ['w/A.html', 'w/A.assets'], 'mcp', at);
    expect(to).toBe('.notwik-trash/20261211-153012-042/w/A.html');
    const entries = await s.list();
    expect(withoutTrash(entries).map((e) => e.path).sort()).toEqual(['B.html', 'w']);
    expect(await listTrash(s, entries)).toEqual([
      { id: '20261211-153012-042', path: 'w/A.html', kind: 'file', deleted: expect.stringMatching(/^2026-12-11T15:30:12/), size: 8, files: 2, by: 'mcp' },
    ]);
  });

  it('gives two deletions in the same millisecond their own folders', async () => {
    const s = new MemoryStorage({ 'A.html': 'a', 'B.html': 'b' });
    await moveToTrash(s, ['A.html'], undefined, at);
    await moveToTrash(s, ['B.html'], undefined, at);
    expect((await listTrash(s, await s.list())).map((i) => [i.id, i.path])).toEqual([['20261211-153012-042-2', 'B.html'], ['20261211-153012-042', 'A.html']]);
  });

  it('lists old deletions without a manifest by walking down to the note, time from the folder name', async () => {
    const s = new MemoryStorage({ '.notwik-trash/20250102-030405-006/x/y/N.html': 'n', '.notwik-trash/20250102-030405-006/x/y/N.assets/i.png': 'i', '.notwik-trash/20250101-000000-000/old/a.html': '', '.notwik-trash/20250101-000000-000/old/b.html': '' });
    const items = await listTrash(s, await s.list());
    expect(items.map((i) => [i.path, i.kind, i.files])).toEqual([['x/y/N.html', 'file', 2], ['old', 'dir', 2]]);
    expect(items[0].deleted).toMatch(/^2025-01-02T03:04:05/);
  });

  it('restores to the original place, with a free name when taken, assets following the note', async () => {
    const s = new MemoryStorage({ 'w/A.html': 'old', 'w/A.assets/p.png': 'png' });
    await moveToTrash(s, ['w/A.html', 'w/A.assets'], undefined, at);
    s.put('w/A.html', 'new');
    const [item] = await listTrash(s, await s.list());
    expect(await restoreFromTrash(s, await s.list(), item)).toBe('w/A 2.html');
    expect(await s.readText('w/A 2.html')).toBe('old');
    expect(await s.readText('w/A 2.assets/p.png')).toBe('png');
    expect(await listTrash(s, await s.list())).toEqual([]);
  });

  it('restores into a folder that no longer exists', async () => {
    const s = new MemoryStorage({ 'gone/A.html': 'a' });
    await moveToTrash(s, ['gone'], undefined, at);
    expect((await s.list()).some((e) => e.path === 'gone')).toBe(false);
    const [item] = await listTrash(s, await s.list());
    expect(item).toMatchObject({ path: 'gone', kind: 'dir' });
    expect(await restoreFromTrash(s, await s.list(), item)).toBe('gone');
    expect(await s.readText('gone/A.html')).toBe('a');
  });

  it('purges chosen items or everything', async () => {
    const s = new MemoryStorage({ 'A.html': 'a', 'B.html': 'b' });
    await moveToTrash(s, ['A.html'], undefined, at);
    await moveToTrash(s, ['B.html'], undefined, new Date(2026, 11, 12));
    const [newest] = await listTrash(s, await s.list());
    await purgeTrash(s, [newest.id]);
    expect((await listTrash(s, await s.list())).map((i) => i.path)).toEqual(['A.html']);
    await purgeTrash(s, 'all');
    expect((await s.list()).length).toBe(0);
  });
});
