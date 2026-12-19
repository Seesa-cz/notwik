// Blocking of remote resources in the edited DOM (D11): a prefix makes the URL unloadable and is removed on save.
import { decodeEntities } from './meta';

export const BLOCKED_PREFIX = 'x-notwik-blocked:';

const PREFIX_RE = /x-notwik-blocked:/gi;
/** How much text behind the prefix decides whether it stands in front of a remote URL. */
const LOOK_AHEAD = 200;
const LOADING_ATTRS = ['src', 'poster', 'background'];
/** Elements whose href loads a resource (a plain link does not). */
const HREF_LOADS = new Set(['image', 'use', 'feimage']);
// CSS tokens that matter here, in the order a browser reads them: comment, string (an unclosed one ends with the line), name of a function.
const CSS_TOKEN_RE = /\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n\r\f]|\\[\s\S])*"?|'(?:[^'\\\n\r\f]|\\[\s\S])*'?|(?:[-\w\u0080-\uffff]|\\[0-9a-f]{1,6}(?:\r\n|[\t\n\f\r ])?|\\[^\n\r\f0-9a-f])+\(?/gi;
// The rest of an unquoted url(...) behind its opening bracket.
const CSS_PLAIN_URL_RE = /([\t\n\f\r ]*)((?![\t\n\f\r "'])(?:[^)\\]|\\[\s\S])*)/y;
const CSS_LOADS_RE = /(?:url|image-set)\(/i;

function decodeCss(s: string): string {
  return s.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|[\t\n\f\r ])?|(\r\n|[\s\S]))/gi, (_m, hex: string | undefined, ch: string) =>
    hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : /[\n\r\f]/.test(ch) ? '' : ch);
}

export function isRemoteUrl(url: string): boolean {
  // Browsers drop control characters and spaces before a URL, tabs and newlines anywhere, and treat backslashes as slashes.
  return /^(https?:|\/\/)/i.test(url.replace(/[\t\n\r]/g, '').replace(/^[\0-\x20]+/, '').replace(/\\/g, '/'));
}

const isRemoteCssUrl = (url: string) => isRemoteUrl(decodeCss(url));

function blockCss(css: string, count: () => void): string {
  let out = '';
  let done = 0;
  const block = (at: number) => {
    out += css.slice(done, at) + BLOCKED_PREFIX;
    done = at;
    count();
  };
  CSS_TOKEN_RE.lastIndex = 0;
  for (let m = CSS_TOKEN_RE.exec(css); m; m = CSS_TOKEN_RE.exec(css)) {
    const token = m[0];
    const quote = token[0] === '"' || token[0] === "'";
    if (quote && isRemoteCssUrl(token.slice(1))) {
      // @import "…", image-set("…") and quoted url("…").
      block(m.index + 1);
    } else if (!quote && token.endsWith('(') && decodeCss(token).toLowerCase() === 'url(') {
      CSS_PLAIN_URL_RE.lastIndex = CSS_TOKEN_RE.lastIndex;
      const plain = CSS_PLAIN_URL_RE.exec(css);
      if (!plain) continue; // A quoted address is the next token.
      if (isRemoteCssUrl(plain[2])) block(plain.index + plain[1].length);
      CSS_TOKEN_RE.lastIndex = CSS_PLAIN_URL_RE.lastIndex;
    }
  }
  return out + css.slice(done);
}

const SPACES = '\t\n\f\r ';

/** Candidates are read as in the HTML standard: an address up to a space, then descriptors up to a comma outside brackets. */
function blockSrcset(value: string, count: () => void): string {
  let out = '';
  let i = 0;
  while (i < value.length) {
    let start = i;
    while (start < value.length && (SPACES.includes(value[start]) || value[start] === ',')) start++;
    let end = start;
    while (end < value.length && !SPACES.includes(value[end])) end++;
    const url = value.slice(start, end);
    if (!url.endsWith(',')) {
      for (let depth = 0; end < value.length && (depth > 0 || value[end] !== ','); end++) {
        if (value[end] === '(') depth++;
        else if (value[end] === ')' && depth) depth--;
      }
    }
    const remote = isRemoteUrl(url);
    if (remote) count();
    out += value.slice(i, start) + (remote ? BLOCKED_PREFIX : '') + value.slice(start, end);
    i = end;
  }
  return out;
}

// A backslash may hide the name of a CSS function in any SVG attribute.
const MAY_LOAD_REMOTE_RE = /\b(?:src|srcset|poster|background|style)\b|(?:url|image-set)\(|\\|<(?:image|use|feimage)\b/i;

/** Returns the input unchanged (same string) when there is nothing to block. */
export function blockRemote(html: string): { html: string; blocked: number } {
  if (!MAY_LOAD_REMOTE_RE.test(html)) return { html, blocked: 0 };
  const template = document.createElement('template');
  template.innerHTML = html;
  let blocked = 0;
  const count = () => { blocked++; };
  for (const el of template.content.querySelectorAll('*')) {
    const name = el.localName.toLowerCase();
    for (const attr of Array.from(el.attributes)) {
      const local = attr.localName.toLowerCase();
      if (LOADING_ATTRS.includes(local) || (local === 'href' && HREF_LOADS.has(name))) {
        if (isRemoteUrl(attr.value)) { attr.value = BLOCKED_PREFIX + attr.value; count(); }
      } else if (local === 'srcset') {
        attr.value = blockSrcset(attr.value, count);
      } else if (local === 'style' || CSS_LOADS_RE.test(decodeCss(attr.value))) {
        // Also SVG presentation attributes such as fill="url(...)".
        attr.value = blockCss(attr.value, count);
      }
    }
    if (name === 'style') el.textContent = blockCss(el.textContent ?? '', count);
  }
  return blocked ? { html: template.innerHTML, blocked } : { html, blocked };
}

/** Removes the prefix in front of remote URLs only, so that ordinary text mentioning it is left alone. */
export function restoreRemote(html: string): string {
  return html.replace(PREFIX_RE, (prefix, at: number) => {
    const next = decodeEntities(html.slice(at + prefix.length, at + prefix.length + LOOK_AHEAD));
    return isRemoteUrl(next) || isRemoteCssUrl(next) ? '' : prefix;
  });
}
