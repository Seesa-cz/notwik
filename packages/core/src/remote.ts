// Blocking of remote resources in the edited DOM (D11): a prefix makes the URL unloadable and is removed on save.

export const BLOCKED_PREFIX = 'x-notwik-blocked:';

// Only in front of a remote URL, so that ordinary text mentioning the prefix is left alone.
const RESTORE_RE = /x-notwik-blocked:(?=\s*(?:https?:|[/\\]{2}))/gi;
const LOADING_ATTRS = ['src', 'poster', 'background'];
/** Elements whose href loads a resource (a plain link does not). */
const HREF_LOADS = new Set(['image', 'use', 'feimage']);
// url(...) with any quoting, or a quoted string (@import "…", image-set("…")).
const CSS_URL_RE = /(url\(\s*)(["']?)([^"')]*)\2|(["'])((?:(?!\4)[^\\\n]|\\.)*)\4/gi;

function decodeCss(s: string): string {
  return s.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_m, hex: string | undefined, ch: string) =>
    hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : ch);
}

export function isRemoteUrl(url: string): boolean {
  // Browsers drop tabs and newlines and treat backslashes as slashes.
  return /^(https?:|\/\/)/i.test(url.replace(/[\t\n\r]/g, '').trim().replace(/\\/g, '/'));
}

function blockCss(css: string, count: () => void): string {
  return css.replace(CSS_URL_RE, (m, fn: string | undefined, q1: string, u1: string, q2: string, u2: string) => {
    const url = fn ? u1 : u2;
    if (!isRemoteUrl(decodeCss(url))) return m;
    count();
    return fn ? `${fn}${q1}${BLOCKED_PREFIX}${url}${q1}` : `${q2}${BLOCKED_PREFIX}${url}${q2}`;
  });
}

function blockSrcset(value: string, count: () => void): string {
  return value.split(/,(?=\s)|,(?=https?:|\/\/)/i).map((candidate) => {
    const lead = /^\s*/.exec(candidate)![0];
    const rest = candidate.slice(lead.length);
    if (!isRemoteUrl(rest)) return candidate;
    count();
    return lead + BLOCKED_PREFIX + rest;
  }).join(',');
}

const MAY_LOAD_REMOTE_RE = /\b(?:src|srcset|poster|background|style)\b|url\(|<(?:image|use|feimage)\b/i;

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
      } else if (local === 'style' || /url\(/i.test(attr.value)) {
        // Also SVG presentation attributes such as fill="url(...)".
        attr.value = blockCss(attr.value, count);
      }
    }
    if (name === 'style') el.textContent = blockCss(el.textContent ?? '', count);
  }
  return blocked ? { html: template.innerHTML, blocked } : { html, blocked };
}

export function restoreRemote(html: string): string {
  return html.replace(RESTORE_RE, '');
}
