// Split a note file into byte-exact prefix/suffix (doctype, head, <body> tag) and the editable body.

export interface NoteParts {
  prefix: string;
  body: string;
  suffix: string;
}

export function splitNote(source: string): NoteParts {
  const open = /<body\b[^>]*>/i.exec(source);
  const closeIdx = source.toLowerCase().lastIndexOf('</body>');
  if (!open || closeIdx < 0 || closeIdx < open.index) {
    return { prefix: '', body: source, suffix: '' };
  }
  const bodyStart = open.index + open[0].length;
  return {
    prefix: source.slice(0, bodyStart),
    body: source.slice(bodyStart, closeIdx),
    suffix: source.slice(closeIdx),
  };
}

export function joinNote(parts: NoteParts): string {
  return parts.prefix + parts.body + parts.suffix;
}
