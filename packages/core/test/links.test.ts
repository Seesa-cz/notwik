import { describe, expect, it } from 'vitest';
import {
  NoteIndex, findAnchors, newNoteDocument, relativeHref, resolveHref, rewriteLinks, searchNotes, updateLinksAfterMove,
} from '../src';
import { MemoryStorage } from './memory-storage';

const doc = (body: string) => newNoteDocument('T').replace('<p></p>', body);

describe('hrefs', () => {
  it('finds anchors but not look-alikes', () => {
    const src = '<!-- <a href="c.html"> --><style>a::after{content:"<a href=s.html>"}</style><div title="<a href=\'d.html\'>"></div>'
      + '<abbr href="no">x</abbr><a class="x" href="A%20b.html?x=1&amp;y=2">l</a><a href=u.html>u</a><svg><a href="v.html"/></svg>';
    expect(findAnchors(src).map((a) => a.href)).toEqual(['A%20b.html?x=1&y=2', 'u.html', 'v.html']);
  });

  it('resolves relative links only inside the DocRoot', () => {
    expect(resolveHref('a/b/n.html', '../Other%20note.html#sec')).toEqual({ path: 'a/Other note.html', suffix: '#sec' });
    expect(resolveHref('n.html', './x/y.html')).toEqual({ path: 'x/y.html', suffix: '' });
    for (const href of ['https://x/a.html', 'mailto:a@b.c', '//host/a', '#top', '/abs.html', '../out.html', '']) {
      expect(resolveHref('n.html', href), href).toBeNull();
    }
  });

  it('builds encoded relative links that resolve back', () => {
    const href = relativeHref('a/b/n.html', "a/Čaj & #1's.html", '#x');
    expect(href).toBe('../%C4%8Caj%20%26%20%231%27s.html#x');
    expect(resolveHref('a/b/n.html', href)).toEqual({ path: "a/Čaj & #1's.html", suffix: '#x' });
  });
});

describe('rewriting', () => {
  it('changes only the affected values', () => {
    const src = '<p><a  data-k="1" href="Old.html#a">x</a> <a href="Else.html">y</a> Old.html <a href=Old.html>z</a></p>';
    expect(rewriteLinks(src, 'n.html', 'n.html', [['Old.html', 'sub/New.html']]))
      .toBe('<p><a  data-k="1" href="sub/New.html#a">x</a> <a href="Else.html">y</a> Old.html <a href="sub/New.html">z</a></p>');
  });

  it('escapes the new value for its quotes', () => {
    const src = `<a href='Old.html?x=1&amp;y=2'>x</a>`;
    expect(rewriteLinks(src, 'n.html', 'n.html', [['Old.html', 'New.html']])).toBe(`<a href='New.html?x=1&amp;y=2'>x</a>`);
  });

  it('fixes incoming links and the links of moved notes', async () => {
    const s = new MemoryStorage({
      'in.html': doc('<a href="d/moved.html">m</a>'),
      'd/moved.html': doc('<a href="sibling.html">s</a> <a href="../in.html">i</a>'),
      'd/sibling.html': doc('<a href="moved.html">m</a>'),
    });
    await s.rename('d/moved.html', 'moved.html');
    expect((await updateLinksAfterMove(s, 'd/moved.html', 'moved.html')).sort()).toEqual(['d/sibling.html', 'in.html', 'moved.html']);
    expect(await s.readText('in.html')).toContain('href="moved.html"');
    expect(await s.readText('moved.html')).toContain('<a href="d/sibling.html">s</a> <a href="in.html">i</a>');
    expect(await s.readText('d/sibling.html')).toContain('href="../moved.html"');
  });

  it('keeps links inside a renamed folder untouched', async () => {
    const s = new MemoryStorage({ 'd/a.html': doc('<a href="b.html">b</a>'), 'd/b.html': doc(''), 'in.html': doc('<a href="d/a.html">a</a>') });
    await s.rename('d', 'e f');
    expect(await updateLinksAfterMove(s, 'd', 'e f')).toEqual(['in.html']);
    expect(await s.readText('in.html')).toContain('href="e%20f/a.html"');
  });
});

describe('NoteIndex', () => {
  it('lists backlinks and broken links and follows changes', async () => {
    const s = new MemoryStorage({ 'a.html': doc('<a href="b.html">b</a> <a href="gone.html">g</a> <a href="https://x.y/">e</a>'), 'b.html': doc('') });
    const index = new NoteIndex();
    await index.update(s, await s.list());
    expect(index.backlinks('b.html').map((n) => n.path)).toEqual(['a.html']);
    expect(index.broken('a.html')).toEqual(['gone.html']);
    s.put('gone.html', doc('<a href="b.html">b</a>'));
    await index.update(s, await s.list());
    expect(index.broken('a.html')).toEqual([]);
    expect(index.backlinks('b.html').map((n) => n.path)).toEqual(['a.html', 'gone.html']);
    await s.remove('a.html');
    await index.update(s, await s.list());
    expect(index.backlinks('b.html').map((n) => n.path)).toEqual(['gone.html']);
  });

  it('re-reads only changed notes and skips notes inside hidden folders', async () => {
    const s = new MemoryStorage({ 'a.html': doc(''), 'b.html': doc(''), 'a.assets/embed.html': doc(''), '.hidden/x.html': doc('') });
    let reads = 0;
    const read = s.readText.bind(s);
    s.readText = (p) => { reads++; return read(p); };
    const index = new NoteIndex();
    expect(index.staleCount(await s.list())).toBe(2);
    await index.update(s, await s.list());
    expect(index.notes.map((n) => n.path)).toEqual(['a.html', 'b.html']);
    expect(index.staleCount(await s.list())).toBe(0);
    await index.update(s, await s.list());
    expect(reads).toBe(2);
    s.put('a.html', doc('<p>new</p>'));
    expect(index.staleCount(await s.list())).toBe(1);
    await index.update(s, await s.list());
    expect(reads).toBe(3);
  });

  it('searches titles and paths without diacritics', () => {
    const notes = [{ path: 'p/Plán.html', title: 'Plán práce' }, { path: 'x.html', title: 'Jiné' }];
    expect(searchNotes(notes, 'plan PRACE')).toEqual([notes[0]]);
    expect(searchNotes(notes, '')).toHaveLength(2);
  });
});
