import { describe, expect, it } from 'vitest';
import { NoteIndex, bodyText, newNoteDocument } from '../src';
import { MemoryStorage } from './memory-storage';

const doc = (title: string, body: string, tags: string[] = []) => newNoteDocument(title, tags).replace(/<h1>.*<\/h1>\n<p><\/p>/, body);

const storage = () => new MemoryStorage({
  'a.html': doc('Plán zahrady', '<p>Zasadit rajčata.</p>', ['dům', 'jaro']),
  'b.html': doc('Nákup', '<p>Koupit hlínu na plán zahrady a <b>raj</b>čata.</p><style>.x { content: "tajne" }</style>', ['dům']),
  'sub/c.html': doc('Jiné', '<ul><li>jedna</li><li>dva</li></ul>' + '<p>' + 'x '.repeat(200) + 'jehla v kupce</p>', ['práce']),
});

async function indexed(s = storage()) {
  const index = new NoteIndex();
  await index.update(s, await s.list());
  return index;
}

describe('bodyText', () => {
  it('separates blocks but not inline formatting and skips styles', () => {
    expect(bodyText('<ul><li>jedna</li><li>dva</li></ul><p><b>raj</b>čata&nbsp;&amp; </p><style>p{}</style>')).toBe('jedna dva rajčata &');
    expect(bodyText('<!-- hidden --><script>x()</script><p>a &lt; b &mdash; c</p><a title="x > y">link</a>')).toBe('a < b — c link');
  });
});

describe('search', () => {
  it('matches every word ignoring case and accents and ranks title matches first', async () => {
    const index = await indexed();
    expect(index.search('PLAN zahrady').map((h) => h.path)).toEqual(['a.html', 'b.html']);
    expect(index.search('rajcata').map((h) => h.path).sort()).toEqual(['a.html', 'b.html']);
    expect(index.search('plan jehla')).toEqual([]);
    expect(index.search('tajne')).toEqual([]);
  });

  it('shows the text around the match', async () => {
    const [hit] = (await indexed()).search('jehla');
    expect(hit.snippet.startsWith('…')).toBe(true);
    expect(hit.snippet).toContain('jehla v kupce');
  });

  it('searches tags and filters by any (or, default) or all (and) selected ones', async () => {
    const index = await indexed();
    expect(index.search('prace').map((h) => h.path)).toEqual(['sub/c.html']);
    expect(index.search('', ['dům']).map((h) => h.path).sort()).toEqual(['a.html', 'b.html']);
    expect(index.search('', ['dům', 'jaro']).map((h) => h.path).sort()).toEqual(['a.html', 'b.html']);
    expect(index.search('', ['dům', 'jaro'], { tagMode: 'and' }).map((h) => h.path)).toEqual(['a.html']);
    expect(index.search('hlinu', ['jaro'])).toEqual([]);
    expect(index.tags()).toEqual([{ tag: 'dům', count: 2 }, { tag: 'jaro', count: 1 }, { tag: 'práce', count: 1 }]);
  });

  it('restores a saved index and re-reads only what changed since', async () => {
    const s = storage();
    const cache = (await indexed(s)).serialize();
    let reads = 0;
    const read = s.readText.bind(s);
    s.readText = (p) => { reads++; return read(p); };

    const restored = new NoteIndex();
    restored.restore(cache);
    expect(await restored.update(s, await s.list())).toBe(false);
    expect(reads).toBe(0);
    expect(restored.search('jehla')).toHaveLength(1);

    s.put('a.html', doc('Plán zahrady', '<p>Okurky.</p>'));
    await s.remove('sub');
    expect(await restored.update(s, await s.list())).toBe(true);
    expect(reads).toBe(1);
    expect(restored.search('okurky')).toHaveLength(1);
    expect(restored.search('jehla')).toEqual([]);
  });

  it('reports progress over the notes it re-reads only', async () => {
    const s = storage();
    const calls: string[] = [];
    const index = new NoteIndex();
    await index.update(s, await s.list(), (done, total) => calls.push(`${done}/${total}`));
    expect(calls).toEqual(['0/3', '1/3', '2/3', '3/3']);
    calls.length = 0;
    s.put('a.html', doc('Plán zahrady', '<p>Okurky.</p>'));
    await index.update(s, await s.list(), (done, total) => calls.push(`${done}/${total}`));
    expect(calls).toEqual(['0/1', '1/1']);
  });

  it('ignores a damaged or foreign cache', () => {
    for (const cache of ['', '{', '{"version":0,"notes":[]}', '{"version":1,"notes":[{"path":1}]}', 'null']) {
      const index = new NoteIndex();
      index.restore(cache);
      expect(index.notes).toEqual([]);
    }
  });
});

describe('search filters', () => {
  it('limits a search to a folder (whole path segments) and caps the hits', async () => {
    const s = new MemoryStorage();
    for (const path of ['a.html', 'proj/b.html', 'proj/dev/c.html', 'project/d.html']) s.put(path, newNoteDocument(path, [], 'cs', {}));
    const index = await indexed(s);
    const paths = (hits: { path: string }[]) => hits.map((h) => h.path).sort();
    expect(paths(index.search('', [], { folder: 'proj' }))).toEqual(['proj/b.html', 'proj/dev/c.html']);
    expect(paths(index.search('', [], { folder: 'proj/' }))).toEqual(['proj/b.html', 'proj/dev/c.html']);
    expect(paths(index.search('', [], { folder: 'proj/dev' }))).toEqual(['proj/dev/c.html']);
    expect(index.search('', [], { limit: 2 })).toHaveLength(2);
    expect(index.search('', [])).toHaveLength(4);
  });
});

describe('statuses', () => {
  it('lists each used status once, also from a restored cache', async () => {
    const s = storage();
    for (const [path, status] of [['a.html', 'seed'], ['b.html', 'active'], ['sub/c.html', 'seed']]) {
      s.put(path, newNoteDocument(path, [], 'cs', { status }));
    }
    const index = await indexed(s);
    expect(index.statuses()).toEqual(['active', 'seed']);
    const restored = new NoteIndex();
    restored.restore(index.serialize());
    expect(restored.statuses()).toEqual(['active', 'seed']);
  });
});
