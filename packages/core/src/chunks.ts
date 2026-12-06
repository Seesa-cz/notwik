// Splits a note body into chunks for semantic search (spec T88): sections at h1–h3, long sections at paragraph and sentence boundaries. Needs a DOM.

export interface Chunk {
  /** Text of the heading the chunk belongs to; '' before the first heading. */
  heading: string;
  text: string;
}

export const CHUNK_SIZE = 1200;

const BLOCKS = new Set(['address', 'article', 'blockquote', 'br', 'caption', 'dd', 'details', 'div', 'dt', 'figure', 'h4', 'h5', 'h6', 'hr', 'li',
  'ol', 'p', 'pre', 'section', 'summary', 'table', 'td', 'th', 'tr', 'ul']);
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
  const template = document.createElement('template');
  template.innerHTML = body;
  const sections: { heading: string; paragraphs: string[] }[] = [{ heading: '', paragraphs: [] }];
  let buffer = '';
  const flush = () => {
    const text = clean(buffer);
    buffer = '';
    if (text) sections[sections.length - 1].paragraphs.push(text);
  };
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        buffer += child.textContent;
      } else if (child.nodeType === 1) {
        const name = (child as Element).localName;
        if (name === 'style' || name === 'script') continue;
        if (HEADINGS.has(name)) {
          flush();
          sections.push({ heading: clean(child.textContent ?? ''), paragraphs: [] });
        } else if (BLOCKS.has(name)) {
          flush();
          walk(child);
          flush();
        } else {
          walk(child);
        }
      }
    }
  };
  walk(template.content);
  flush();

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
