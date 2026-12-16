// Validation and autofix of a note body against the HTML note profile (D43, spec T79); used by the MCP write tools.
// Autofix: scripts and other active content are removed, inline colors become palette classes. Everything else is reported, never changed.
import { sameCanonicalHtml } from './normalize';
import { normalizeColorsInDocument, type PaletteColors } from './color-classes';
import { blockAliases, lightPaletteColors, paletteNames, paletteNameSet } from './palette';
import { sanitizeBody } from './sanitize';

export interface ProfileIssue {
  level: 'warning';
  message: string;
}

export interface ProfileResult {
  /** The body to store: sanitized, colors as classes. */
  html: string;
  issues: ProfileIssue[];
}

const ALLOWED_STYLE = new Set(['text-align', 'width', 'height']);
const CLASS_RE = /^nw-(bg-|fill-|stroke-)?([a-z]+)$/;

export function checkHtmlProfile(body: string, palette: PaletteColors = lightPaletteColors): ProfileResult {
  const issues: ProfileIssue[] = [];
  const warn = (message: string) => issues.push({ level: 'warning', message });

  const sanitized = sanitizeBody(body);
  if (!sameCanonicalHtml(body, sanitized)) warn('Disallowed content was removed (scripts, event handlers, forms, iframes, objects or embeds).');

  // Parse once for both color normalization and profile validation.
  const doc = new DOMParser().parseFromString(`<body>${sanitized}`, 'text/html');
  const changes = normalizeColorsInDocument(doc, palette);
  for (const c of changes) {
    warn(c.to ? `Inline "${c.from}" was replaced by the class ${c.to}; use palette classes instead of inline colors.` : `Inline "${c.from}" was dropped; use a palette class on a span if the color matters.`);
  }

  let hasStyleEl = false;
  const unknown = new Set<string>();
  const stylesSeen = new Set<string>();
  for (const el of doc.body.querySelectorAll<HTMLElement>('*')) {
    if (el.localName === 'style') hasStyleEl = true;
    const text: string[] = [];
    const bg: string[] = [];
    for (const cls of el.classList) {
      if (!cls.startsWith('nw-') || cls in blockAliases) continue;
      const m = CLASS_RE.exec(cls);
      if (!m || !paletteNameSet.has(m[2])) unknown.add(cls);
      else if (m[1] === 'bg-') bg.push(cls);
      else if (!m[1]) text.push(cls);
    }
    if (text.length > 1 || bg.length > 1) warn(`<${el.localName}> has more than one ${text.length > 1 ? 'text' : 'background'} color class (${[...text, ...bg].join(' ')}); at most one of each.`);
    if ((text.includes('nw-white') || text.includes('nw-black')) && !el.closest('[class*="nw-bg-"]')) {
      warn(`${text.find((c) => c === 'nw-white' || c === 'nw-black')} is invisible on one of the themes without a nw-bg-* background; put it on a dark/light nw-bg-* element.`);
    }
    if (el.hasAttribute('style')) {
      for (let i = 0; i < el.style.length; i++) if (!ALLOWED_STYLE.has(el.style[i])) stylesSeen.add(el.style[i]);
    }
  }
  if (hasStyleEl) warn('A <style> element is not part of the profile; colors are palette classes (nw-<name>, nw-bg-<name>) and the app provides the CSS.');
  if (unknown.size) warn(`Unknown palette classes: ${[...unknown].join(', ')}. Names: ${paletteNames.join(' ')}.`);
  if (stylesSeen.size) warn(`Inline style properties outside the profile: ${[...stylesSeen].join(', ')} (allowed: ${[...ALLOWED_STYLE].join(', ')}).`);
  return { html: doc.body.innerHTML, issues };
}
