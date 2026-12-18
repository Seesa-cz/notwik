import { describe, expect, it } from 'vitest';
import { diffNoteContent, newNoteDocument, NoteSession, type EditorPort, type NoteSnapshot } from '../src';
import { MemoryStorage } from './memory-storage';

const snap = (body: string, extra: Partial<Omit<NoteSnapshot, 'body'>> = {}): NoteSnapshot => ({
  title: extra.title ?? 'Note',
  tags: extra.tags ?? [],
  properties: { author: '', status: '', created: '', modified: '', ...extra.properties },
  body,
});

describe('diffNoteContent', () => {
  it('treats HTML formatting noise, entities, bogus markers and timestamps as identical', () => {
    const disk = snap(
      '<p>Hello&nbsp;  world</p>\n<ul><li>One</li><li>Two</li></ul>',
      { properties: { author: 'a', status: 'ok', created: '2026-01-01', modified: '2026-12-18T10:00:00Z' } },
    );
    const local = snap(
      '  <p>Hello world<br data-mce-bogus="1"></p><ul>\n  <li>One\u200b</li>\n  <li>Two</li>\n</ul><p><br data-mce-bogus="1"></p>',
      { properties: { author: 'a', status: 'ok', created: '2026-01-01', modified: '2026-12-18T11:00:00Z' } },
    );
    const diff = diffNoteContent(disk, local);
    expect(diff.identical).toBe(true);
    expect(diff.changedCount).toBe(0);
    expect(diff.blocks.every((b) => b.status === 'same')).toBe(true);
  });

  it('pairs a modified paragraph at word level and leaves unchanged blocks intact', () => {
    const disk = snap('<h1>Intro</h1><p>Alpha old beta</p><p>Footer stays.</p>');
    const local = snap('<h1>Intro</h1><p>Alpha new beta!</p><p>Footer stays.</p>');
    const diff = diffNoteContent(disk, local);
    expect(diff.identical).toBe(false);
    expect(diff.blocks.map((b) => b.status)).toEqual(['same', 'modified', 'same']);
    const mod = diff.blocks[1];
    expect(mod.disk?.spans?.filter((s) => s.status === 'removed').map((s) => s.token.text)).toEqual(['old', 'beta']);
    expect(mod.local?.spans?.filter((s) => s.status === 'added').map((s) => s.token.text)).toEqual(['new', 'beta!']);
    expect(mod.local?.spans?.filter((s) => s.status === 'same' && s.token.kind === 'text').map((s) => s.token.text)).toEqual(['Alpha']);
  });

  it('detects inline formatting changes on identical words (bold, palette colors, links)', () => {
    const disk = snap('<p>Important colored <a href="a.html">target</a></p>');
    const local = snap('<p><strong>Important</strong> <span class="nw-bg-yellow">colored</span> <a href="b.html">target</a></p>');
    const diff = diffNoteContent(disk, local);
    expect(diff.blocks).toHaveLength(1);
    const block = diff.blocks[0];
    expect(block.status).toBe('modified');
    expect(block.formatChanges).toEqual(expect.arrayContaining(['bold', 'bg', 'link']));
    const formatted = block.local?.spans?.filter((s) => s.status === 'formatted') ?? [];
    expect(formatted.map((s) => [s.token.text, s.formatChanges])).toEqual([
      ['Important', ['bold']],
      ['colored', ['bg']],
      ['target', ['link']],
    ]);
  });

  it('detects block-level formatting changes (heading level, callout kind, checklist toggle, code language)', () => {
    const disk = snap(
      '<p>Section title</p><div class="nw-note">Watch out</div><ul><li><input type="checkbox">Ship it</li></ul><pre><code>echo 1\necho 2</code></pre>',
    );
    const local = snap(
      '<h2>Section title</h2><div class="nw-warn">Watch out</div><ul><li><input type="checkbox" checked>Ship it</li></ul><pre><code class="language-bash">echo 1\necho 3</code></pre>',
    );
    const diff = diffNoteContent(disk, local);
    expect(diff.blocks).toHaveLength(4);
    expect(diff.blocks[0]).toMatchObject({ status: 'modified', formatChanges: ['block'] });
    expect(diff.blocks[1]).toMatchObject({ status: 'modified', formatChanges: ['callout'] });
    expect(diff.blocks[2]).toMatchObject({ status: 'modified', formatChanges: ['checkbox'] });
    expect(diff.blocks[3]).toMatchObject({ status: 'modified', formatChanges: ['language'] });
    expect(diff.blocks[3].disk?.codeLines).toEqual([{ status: 'same', text: 'echo 1' }, { status: 'removed', text: 'echo 2' }]);
    expect(diff.blocks[3].local?.codeLines).toEqual([{ status: 'same', text: 'echo 1' }, { status: 'added', text: 'echo 3' }]);
  });

  it('diffs table cells and added rows without flattening the table into HTML tags', () => {
    const disk = snap('<table><tr><th>Key</th><th>Val</th></tr><tr><td>A</td><td>10</td></tr></table>');
    const local = snap('<table><tr><th>Key</th><th>Val</th></tr><tr><td>A</td><td class="nw-bg-green">20</td></tr><tr><td>B</td><td>30</td></tr></table>');
    const diff = diffNoteContent(disk, local);
    expect(diff.blocks).toHaveLength(1);
    const table = diff.blocks[0];
    expect(table.status).toBe('modified');
    expect(table.tableRows?.map((r) => r.status)).toEqual(['same', 'modified', 'added']);
    expect(table.tableRows?.[1].localCells[1].changed).toBe(true);
    expect(table.tableRows?.[1].localCells[1].bg).toBe('green');
  });

  it('reports user-editable property changes and works with NoteSession.conflictVersions()', async () => {
    const initial = newNoteDocument('Alpha', ['one'], 'cs', { author: 'pavel', status: 'draft' }).replace('<p></p>', '<p>Original</p>');
    const external = newNoteDocument('Alpha 2', ['one', 'two'], 'cs', { author: 'anna', status: 'review' }).replace('<p></p>', '<p>Theirs</p>');
    const storage = new MemoryStorage({ 'a.html': initial });
    let body = '';
    const editor: EditorPort = {
      load(b) { body = b.trim(); },
      relocate() {},
      getBody() { return body; },
    };
    const session = new NoteSession(storage, editor);
    await session.open('a.html');
    body = body.replace('Original', 'Mine');
    session.setProperty('status', 'final');
    storage.put('a.html', external);
    expect(await session.save()).toBe(false);
    const versions = await session.conflictVersions();
    expect(versions).not.toBeNull();
    const diff = diffNoteContent(versions!.disk, versions!.local);
    expect(diff.properties).toEqual([
      { field: 'title', disk: 'Alpha 2', local: 'Alpha' },
      { field: 'tags', disk: 'one, two', local: 'one' },
      { field: 'status', disk: 'review', local: 'final' },
      { field: 'author', disk: 'anna', local: 'pavel' },
    ]);
    expect(diff.blocks.map((b) => b.status)).toEqual(['modified', 'modified']);
  });
});
