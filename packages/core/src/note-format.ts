// The "note format" interface (D44): everything that depends on how a note is stored — properties, searchable text, links, a new document.
// HTML is the first implementation; the index, the MCP server and note creation go through this interface, so another format can be added without touching them.
import { findLinksAndImages, resolveHref } from './links';
import { isoTimestamp, newNoteDocument, readProperties, readTags, readTitle, type NoteProperties } from './meta';
import { splitNote } from './note';
import { isNotePath, noteStem } from './paths';
import { chunkBody, type Chunk } from './chunks';
import { bodyText } from './search';
import { markdownFormat } from './markdown';

/** What a format reads from a note file. */
export interface NoteInfo {
  title: string;
  tags: string[];
  properties: NoteProperties;
  /** Body text without markup, for search. */
  text: string;
  /** Links to other files, with the DocRoot path they point to. */
  links: { href: string; target: string }[];
  /** DocRoot paths of referenced images. */
  images: string[];
}

export interface NewNoteOptions {
  tags?: string[];
  lang?: string;
  author?: string;
  now?: Date;
}

export interface NoteFormat {
  id: string;
  /** True when the app only shows the notes of this format (no editing, renaming, moving or deleting). */
  readOnly: boolean;
  /** The body as HTML, as the editor shows it. */
  html(content: string): string;
  /** True for the paths this format stores. */
  handles(path: string): boolean;
  /** Reads a note file; `path` is the DocRoot path (links are resolved against it). */
  read(path: string, content: string): NoteInfo;
  /** Text chunks for semantic search. */
  chunks(content: string): Chunk[];
  /** Metadata + chunks for semantic indexing in a single parse (avoids bodyText/link extraction). */
  readSemantic?(path: string, content: string): { title: string; tags: string[]; chunks: Chunk[] };
  /** The content of a new note file. */
  newDocument(title: string, options?: NewNoteOptions): string;
}

export const htmlFormat: NoteFormat = {
  id: 'html',
  readOnly: false,
  handles: isNotePath,
  html: (content) => splitNote(content).body,
  read(path, content) {
    const parts = splitNote(content);
    const { anchors, images } = findLinksAndImages(parts.body);
    const links = anchors.flatMap((a) => {
      const target = resolveHref(path, a.href);
      return target ? [{ href: a.href, target: target.path }] : [];
    });
    return {
      title: readTitle(parts.prefix) || noteStem(path),
      tags: readTags(parts.prefix),
      properties: readProperties(parts.prefix),
      text: bodyText(parts.body),
      links,
      images: images.flatMap((i) => resolveHref(path, i.href)?.path ?? []),
    };
  },
  chunks: (content) => chunkBody(splitNote(content).body),
  readSemantic(path, content) {
    const parts = splitNote(content);
    return {
      title: readTitle(parts.prefix) || noteStem(path),
      tags: readTags(parts.prefix),
      chunks: chunkBody(parts.body),
    };
  },
  newDocument(title, { tags = [], lang = 'cs', author = '', now = new Date() } = {}) {
    return newNoteDocument(title, tags, lang, { author, created: isoTimestamp(now) });
  },
};

/** The formats known to the core; the first that handles a path wins. */
export const noteFormats: readonly NoteFormat[] = [htmlFormat, markdownFormat];

export function formatFor(path: string, formats: readonly NoteFormat[] = noteFormats): NoteFormat | null {
  return formats.find((f) => f.handles(path)) ?? null;
}
