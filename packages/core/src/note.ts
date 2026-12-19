// Split a note file into byte-exact prefix/suffix (doctype, head, <body> tag) and the editable body.
import { openTags } from './html-scan';

export interface NoteParts {
  prefix: string;
  body: string;
  suffix: string;
}

function lastBodyClose(source: string): number {
  const tailStart = Math.max(0, source.length - 256);
  const inTail = source.slice(tailStart).toLowerCase().lastIndexOf('</body>');
  if (inTail >= 0) return tailStart + inTail;
  let last = -1;
  const re = /<\/body>/gi;
  for (let m = re.exec(source); m; m = re.exec(source)) last = m.index;
  return last;
}

export function splitNote(source: string): NoteParts {
  const open = openTags(source, 'body').next().value;
  const closeIdx = open ? lastBodyClose(source) : -1;
  if (!open || closeIdx < 0 || closeIdx < open.index) {
    return { prefix: '', body: source, suffix: '' };
  }
  const bodyStart = open.index + open.tag.length;
  return {
    prefix: source.slice(0, bodyStart),
    body: source.slice(bodyStart, closeIdx),
    suffix: source.slice(closeIdx),
  };
}

export function joinNote(parts: NoteParts): string {
  return parts.prefix + parts.body + parts.suffix;
}
