import { describe, expect, it } from 'vitest';
import { buildTree, formatFor, markdownFormat, NoteIndex, NoteSession, SemanticSync, type EditorPort, type SemanticIndex, type SemanticNote } from '../src';
import { MemoryStorage } from './memory-storage';

const MD = `---
title: Cisco notes
tags: [network, "#cisco"]
status: active
author: Pavel
created: 2026-11-01
updated: 2026-12-01
---
# Setup

Text with a [link](../b/Other.html) and **bold**.

- [ ] task
<script>alert(1)</script>
`;

describe('markdown format', () => {
  it('reads title, tags and properties from the frontmatter, text and links from the body', () => {
    expect(formatFor('a/n.md')).toBe(markdownFormat);
    const info = markdownFormat.read('a/n.md', MD);
    expect(info.title).toBe('Cisco notes');
    expect(info.tags).toEqual(['network', 'cisco']);
    expect(info.properties).toEqual({ author: 'Pavel', status: 'active', created: '2026-11-01', modified: '2026-12-01' });
    expect(info.text).toContain('Text with a link and bold.');
    expect(info.text).not.toContain('title:');
    expect(info.links).toEqual([{ href: '../b/Other.html', target: 'b/Other.html' }]);
  });

  it('falls back to the file name without frontmatter and takes a comma-separated tag list', () => {
    expect(markdownFormat.read('x/Plain.md', '# Hi\n').title).toBe('Plain');
    expect(markdownFormat.read('x/T.md', '---\ntags: a, b\n---\nx').tags).toEqual(['a', 'b']);
    expect(markdownFormat.read('x/Bad.md', '---\ntitle: [oops\n---\nbody').title).toBe('Bad');
  });

  it('chunks the rendered body by headings', () => {
    expect(markdownFormat.chunks(MD)[0]).toMatchObject({ heading: 'Setup' });
  });

  it('is part of the tree (read only), the note index and the semantic sync', async () => {
    const storage = new MemoryStorage({ 'a/n.md': MD, 'a/h.html': '<html><head><title>H</title></head><body><p>x</p></body></html>', 'a/x.txt': 'no' });
    const tree = buildTree(await storage.list());
    expect(tree[0].children.map((n) => [n.name, n.readOnly ?? false])).toEqual([['h.html', false], ['n.md', true]]);
    const index = new NoteIndex();
    await index.update(storage, await storage.list());
    expect(index.notes.map((n) => n.path).sort()).toEqual(['a/h.html', 'a/n.md']);
    const uploads: SemanticNote[] = [];
    const service: SemanticIndex = {
      available: async () => true, sync: async (n) => ({ stale: n.map((x) => x.path), removed: 0 }),
      upsert: async (notes) => { uploads.push(...notes); }, remove: async () => {}, search: async () => [],
    };
    await new SemanticSync(storage, service).syncAll(await storage.list());
    expect(uploads.find((n) => n.path === 'a/n.md')).toMatchObject({ title: 'Cisco notes', tags: ['network', 'cisco'] });
  });
});

describe('NoteSession with a Markdown note', () => {
  class FakeEditor implements EditorPort {
    body = '';
    path = '';
    readOnly: boolean | undefined;
    load(body: string, path: string, readOnly?: boolean) { this.body = body; this.path = path; this.readOnly = readOnly; }
    relocate(path: string) { this.path = path; }
    getBody() { return this.body; }
  }

  it('shows the rendered, sanitized body read only and never writes', async () => {
    const storage = new MemoryStorage({ 'n.md': MD });
    const editor = new FakeEditor();
    const session = new NoteSession(storage, editor);
    await session.open('n.md');
    expect(editor.readOnly).toBe(true);
    expect(editor.body).toContain('<h1>Setup</h1>');
    expect(editor.body).not.toContain('<script');
    expect(session.readOnly).toBe(true);
    expect(session.canTag).toBe(false);
    expect(session.tags).toEqual(['network', 'cisco']);
    expect(session.properties.status).toBe('active');
    editor.body = '<p>changed</p>';
    expect(session.dirty).toBe(false);
    expect(await session.save()).toBe(true);
    expect(storage.writes).toBe(0);
  });

  it('follows a change on disk', async () => {
    const storage = new MemoryStorage({ 'n.md': '# One\n' });
    const editor = new FakeEditor();
    const session = new NoteSession(storage, editor);
    await session.open('n.md');
    storage.put('n.md', '# Two\n');
    await session.checkExternal();
    expect(editor.body).toContain('Two');
  });
});
