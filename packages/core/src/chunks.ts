// Splits a note body into chunks for semantic search (spec T88): sections at h1–h3, long sections at paragraph and sentence boundaries. DOM-free.
import { BLOCK_TAGS, scanHtml } from './html-text';

export interface Chunk {
  /** Text of the heading the chunk belongs to; '' before the first heading. */
  heading: string;
  text: string;
}

export const CHUNK_SIZE = 1200;

const HEADINGS = new Set(['h1', 'h2', 'h3']);

const clean = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Cuts text longer than `size` at sentence ends where possible, otherwise at spaces or hard. */
function cut(text: string, size: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const window = rest.slice(0, size);
    const at = Math.max(window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '));
    const space = window.lastIndexOf(' ');
    const end = at > size / 3 ? at + 1 : space > size / 3 ? space : size;
    out.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export function chunkBody(body: string, size = CHUNK_SIZE): Chunk[] {
  const sections: { heading: string; paragraphs: string[] }[] = [{ heading: '', paragraphs: [] }];
  let buffer = '';
  let headingTag: string | null = null;
  let headingBuf = '';

  const flushParagraph = () => {
    const text = clean(buffer);
    buffer = '';
    if (text) sections[sections.length - 1].paragraphs.push(text);
  };
  const finishHeading = () => {
    if (headingTag === null) return;
    sections.push({ heading: clean(headingBuf), paragraphs: [] });
    headingTag = null;
    headingBuf = '';
  };

  scanHtml(
    body,
    (text) => {
      if (headingTag !== null) headingBuf += text;
      else buffer += text;
    },
    (name, closing) => {
      if (HEADINGS.has(name)) {
        if (!closing) {
          finishHeading();
          flushParagraph();
          headingTag = name;
          headingBuf = '';
        } else if (headingTag === name) {
          finishHeading();
        }
      } else if (BLOCK_TAGS.has(name) && name !== 'text') {
        if (headingTag !== null) {
          if (!closing) { finishHeading(); }
        } else {
          flushParagraph();
        }
      }
    },
  );
  finishHeading();
  flushParagraph();

  const chunks: Chunk[] = [];
  for (const { heading, paragraphs } of sections) {
    let current = '';
    const push = () => {
      if (current) chunks.push({ heading, text: current });
      current = '';
    };
    for (const paragraph of paragraphs.flatMap((p) => (p.length > size ? cut(p, size) : [p]))) {
      if (current && current.length + 1 + paragraph.length > size) push();
      current = current ? `${current}\n${paragraph}` : paragraph;
    }
    push();
    // A heading without text below it is still worth finding.
    if (!paragraphs.length && heading) chunks.push({ heading, text: heading });
  }
  return chunks;
}
