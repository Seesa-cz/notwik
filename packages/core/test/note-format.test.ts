import { describe, expect, it } from 'vitest';
import { formatFor, htmlFormat, noteFormats, type NoteFormat } from '../src/index';

const note = `<!DOCTYPE html>
<html><head><title>Topic</title><meta name="keywords" content="a, b"><meta name="status" content="draft"></head>
<body><h1>Topic</h1><p>Some <b>text</b> <a href="other.html">other</a> <a href="https://x.org">web</a></p><img src="Topic.assets/p.png"></body></html>`;

describe('htmlFormat', () => {
  it('reads title, tags, properties, text, links and images', () => {
    const info = htmlFormat.read('dir/Topic.html', note);
    expect(info.title).toBe('Topic');
    expect(info.tags).toEqual(['a', 'b']);
    expect(info.properties.status).toBe('draft');
    expect(info.text).toContain('Some text other web');
    expect(info.links).toEqual([{ href: 'other.html', target: 'dir/other.html' }]);
    expect(info.images).toEqual(['dir/Topic.assets/p.png']);
  });

  it('falls back to the file name when there is no title', () => {
    expect(htmlFormat.read('x/Name.html', '<body><p>a</p></body>').title).toBe('Name');
  });

  it('creates a document that reads back', () => {
    const doc = htmlFormat.newDocument('New one', { tags: ['t'], author: 'me', now: new Date('2026-12-06T10:00:00') });
    const info = htmlFormat.read('New one.html', doc);
    expect(info.title).toBe('New one');
    expect(info.tags).toEqual(['t']);
    expect(info.properties.author).toBe('me');
    expect(info.properties.created).toMatch(/^2026-12-06T10:00:00/);
  });
});

describe('formatFor', () => {
  it('picks the first format that handles the path', () => {
    expect(formatFor('a/b.html')).toBe(htmlFormat);
    expect(formatFor('a/b.png')).toBeNull();
    const other: NoteFormat = { ...htmlFormat, id: 'other', handles: (p) => p.endsWith('.txt') };
    expect(formatFor('a.txt', [...noteFormats, other])?.id).toBe('other');
    expect(formatFor('a/b.md')?.id).toBe('markdown');
  });
});
