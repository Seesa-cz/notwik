// Markdown notes (T145), read only: YAML frontmatter gives title, tags and properties; the body is rendered to HTML with marked, and the
// HTML path of the core (links, search text, chunks) does the rest. Obsidian syntax ([[wikilinks]], callouts) is not interpreted.
import { Marked } from 'marked';
import { isMap, parseDocument } from 'yaml';
import { chunkBody } from './chunks';
import { findLinksAndImages, resolveHref } from './links';
import { parseTags, type NoteProperties } from './meta';
import type { NoteFormat } from './note-format';
import { isMarkdownPath, noteStem } from './paths';
import { bodyText } from './search';

const marked = new Marked({ gfm: true, async: false });
const FRONTMATTER = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/** The frontmatter as a plain object ({} when missing or not a YAML mapping) and the Markdown after it. */
export function splitFrontmatter(content: string): { data: Record<string, unknown>; body: string } {
  const match = FRONTMATTER.exec(content);
  if (!match) return { data: {}, body: content.replace(/^﻿/, '') };
  const doc = parseDocument(match[1]);
  const data = !doc.errors.length && isMap(doc.contents) ? (doc.toJS() as Record<string, unknown>) : {};
  return { data, body: content.slice(match[0].length) };
}

/** The body of a Markdown note as HTML (not sanitized: the caller decides). */
export function markdownHtml(content: string): string {
  return marked.parse(splitFrontmatter(content).body) as string;
}

const text = (value: unknown): string => (value === null || value === undefined || typeof value === 'object' ? '' : String(value).trim());

/** `tags: [a, b]`, a list, or `tags: a, b`; Obsidian's leading '#' is dropped. */
function frontmatterTags(value: unknown): string[] {
  const list = Array.isArray(value) ? value.map(text) : text(value).split(',');
  return parseTags(list.map((t) => t.trim().replace(/^#/, '')).join(','));
}

/** Metadata and raw body of a Markdown note without rendering HTML or touching the DOM. */
export function markdownMeta(path: string, content: string): { title: string; tags: string[]; properties: NoteProperties; body: string } {
  const { data, body } = splitFrontmatter(content);
  return {
    title: text(data.title) || noteStem(path),
    tags: frontmatterTags(data.tags),
    properties: {
      author: text(data.author),
      status: text(data.status),
      created: text(data.created ?? data.date),
      modified: text(data.modified ?? data.updated),
    },
    body,
  };
}

export const markdownFormat: NoteFormat = {
  id: 'markdown',
  readOnly: true,
  handles: isMarkdownPath,
  html: markdownHtml,
  read(path, content) {
    const { title, tags, properties, body } = markdownMeta(path, content);
    const html = marked.parse(body) as string;
    const { anchors, images } = findLinksAndImages(html);
    return {
      title,
      tags,
      properties,
      text: bodyText(html),
      links: anchors.flatMap((a) => {
        const target = resolveHref(path, a.href);
        return target ? [{ href: a.href, target: target.path }] : [];
      }),
      images: images.flatMap((i) => resolveHref(path, i.href)?.path ?? []),
    };
  },
  chunks: (content) => chunkBody(markdownHtml(content)),
  readSemantic(path, content) {
    const { title, tags, body } = markdownMeta(path, content);
    return { title, tags, chunks: chunkBody(marked.parse(body) as string) };
  },
  newDocument() {
    throw new Error('Markdown notes are read only');
  },
};
