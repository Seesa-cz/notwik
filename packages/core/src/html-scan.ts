// Finding tags in raw HTML text in linear time. Regular expressions that retry at every '<' take minutes on a crafted or damaged
// note of a few kB and would block the server or the app (T190), so the tag ends and closing marks are looked up here instead.

/** Opening tags `<name …>` in order, up to the first '>' of each. */
export function* openTags(source: string, name: string): Generator<{ index: number; tag: string }> {
  const start = new RegExp(`<${name}\\b`, 'gi');
  for (let m = start.exec(source); m; m = start.exec(source)) {
    const close = source.indexOf('>', start.lastIndex);
    if (close < 0) return;
    yield { index: m.index, tag: source.slice(m.index, close + 1) };
    start.lastIndex = close + 1;
  }
}

/** Lookups for one pass over `source` from its start to its end; what was found missing once is not searched for again. */
export class TagScanner {
  /** Quotes that lead to no tag end. */
  private readonly dead = new Set<number>();
  private readonly missing = new Set<string>();
  /** The first quote or '>' at or behind `from`, valid for every start up to it. */
  private next = { from: 0, at: -1 };

  constructor(private readonly source: string) {}

  /** Position behind the '>' ending a tag, where `from` lies inside the tag; a '>' in a quoted value does not count. -1 = no end. */
  tagEnd(from: number): number {
    if (from < this.next.from || from > this.next.at) this.next = { from, at: this.special(from) };
    const visited: number[] = [];
    let at = this.next.at;
    while (at < this.source.length && !this.dead.has(at)) {
      if (this.source[at] === '>') return at + 1;
      visited.push(at);
      const close = this.source.indexOf(this.source[at], at + 1);
      if (close < 0) break;
      at = this.special(close + 1);
    }
    for (const quote of visited) this.dead.add(quote);
    return -1;
  }

  /** Position behind the next `-->`, or -1. */
  commentEnd(from: number): number {
    return this.behind('-->', /-->/g, from);
  }

  /** Position behind the next `</name>`, or -1. */
  elementEnd(name: string, from: number): number {
    return this.behind(name, new RegExp(`</${name}\\s*>`, 'gi'), from);
  }

  private behind(key: string, pattern: RegExp, from: number): number {
    if (this.missing.has(key)) return -1;
    pattern.lastIndex = from;
    if (pattern.test(this.source)) return pattern.lastIndex;
    this.missing.add(key);
    return -1;
  }

  /** Position of the first quote or '>' at or behind `from`; the length of the source when there is none. */
  private special(from: number): number {
    for (let i = from; i < this.source.length; i++) {
      const c = this.source.charCodeAt(i);
      if (c === 34 || c === 39 || c === 62) return i;
    }
    return this.source.length;
  }
}
