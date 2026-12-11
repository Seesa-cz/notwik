// Converts an Obsidian vault subset to a notwik DocRoot: .md -> .html, frontmatter -> <head> meta.
// Usage: npm run import:obsidian -- <vaultDir> <destDocRoot> <folder>... [--exclude=<vault-relative folder>]...
// <folder> = vault-relative folder to convert ('.' = the whole vault); non-.md files are skipped, unresolved wikilinks stay as [[...]] text.
// --exclude leaves a folder (and everything below it) out; wikilinks to excluded notes stay as text.
// Dev history notes (projects/<slug>/dev/TASK|PROGRESS|DECISIONS.md) are converted to the form the notwik_dev_* tools read and write (D55):
// task states stay as text ([x] T1 ...), no automatic links, decision fields as separate paragraphs.
// A Mimir category file (<folder>/.mimir.yaml) becomes the folder settings <folder>/.notwik-folder.yaml with its `usage` text as `description` (T143).
import fs from 'node:fs';
import path from 'node:path';
import MarkdownIt from 'markdown-it';
import YAML from 'yaml';

const [src, dest, ...rest] = process.argv.slice(2);
const excluded = rest.filter((a) => a.startsWith('--exclude=')).map((a) => a.slice('--exclude='.length).replace(/\/+$/, ''));
const folders = rest.filter((a) => !a.startsWith('--exclude='));
if (!src || !dest || !folders.length) throw new Error('usage: obsidian-to-notwik.mjs <src> <dest> <folder>...');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');
const posix = (p) => p.split(path.sep).join('/');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const files = folders.flatMap((f) => walk(path.join(src, f))).map((p) => posix(path.relative(src, p)))
  .filter((rel) => !excluded.some((x) => rel === x || rel.startsWith(`${x}/`)));
const notes = files.filter((rel) => rel.endsWith('.md'));
const isCategory = (rel) => path.posix.basename(rel) === '.mimir.yaml';
const categories = files.filter(isCategory);
const skipped = files.filter((rel) => !rel.endsWith('.md') && !isCategory(rel));

// Wikilink targets: by vault path without extension and by bare file name (Obsidian shortest-path form).
const byPath = new Map();
const byName = new Map();
for (const rel of notes) {
  const stem = rel.slice(0, -3);
  byPath.set(stem.toLowerCase(), rel);
  const name = path.posix.basename(stem).toLowerCase();
  byName.set(name, byName.has(name) ? null : rel); // null = ambiguous
}
function resolveWiki(target) {
  const t = target.trim().replace(/\.md$/i, '').toLowerCase();
  if (byPath.has(t)) return byPath.get(t);
  // A path below a folder of the vault (Mimir paths start inside `mimir-kb/`): the one note whose path ends with it.
  if (t.includes('/')) {
    const tails = [...byPath].filter(([stem]) => stem.endsWith(`/${t}`));
    if (tails.length === 1) return tails[0][1];
  }
  return byName.get(path.posix.basename(t)) ?? null;
}

const hrefFrom = (fromRel, toRel) => {
  const r = path.posix.relative(path.posix.dirname(fromRel), toRel.replace(/\.md$/i, '.html'));
  return r.split('/').map(encodeURIComponent).join('/');
};

const stats = { notes: 0, links: 0, unresolved: new Map(), callouts: 0, checkboxes: 0, devNotes: 0, folderTexts: 0 };

function wikilinkPlugin(md) {
  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const s = state.src.slice(state.pos);
    const m = /^(!?)\[\[([^\]\n]+)\]\]/.exec(s);
    if (!m) return false;
    if (!silent) {
      const [target, alias] = m[2].split('|');
      const [file, heading] = target.split('#');
      const label = alias?.trim() || (heading ? `${file.trim() || ''}${file.trim() ? ' › ' : ''}${heading.trim()}` : file.trim());
      const rel = file.trim() ? resolveWiki(file) : state.env.rel;
      const tok = state.push('html_inline', '', 0);
      if (rel) {
        stats.links++;
        tok.content = `<a href="${escAttr(hrefFrom(state.env.rel, rel))}">${esc(label)}</a>`;
      } else {
        stats.unresolved.set(file.trim(), (stats.unresolved.get(file.trim()) ?? 0) + 1);
        tok.content = esc(m[0]);
      }
    }
    state.pos += m[0].length;
    return true;
  });
  // Relative Markdown links to .md notes point to the converted .html files.
  const defaultOpen = md.renderer.rules.link_open ?? ((t, i, o, e, self) => self.renderToken(t, i, o));
  md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
    const href = tokens[idx].attrGet('href') ?? '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(href) && /\.md(#|$)/i.test(href)) {
      tokens[idx].attrSet('href', href.replace(/\.md(#|$)/i, '.html$1'));
    }
    return defaultOpen(tokens, idx, opts, env, self);
  };
}

const md = new MarkdownIt({ html: true, linkify: true, breaks: false }).use(wikilinkPlugin);
// Dev notes are full of file names (README.md, run.sh) that linkify would turn into links, and of <placeholders> that must stay text, not tags.
const devMd = new MarkdownIt({ html: false, linkify: false, breaks: false }).use(wikilinkPlugin);
const DEV_NOTE = /(^|\/)projects\/[^/]+\/dev\/(TASK|PROGRESS|DECISIONS)\.md$/;
const DECISION_FIELDS = /^(Context|Decision|Rejected|Consequences|Tasks):[ \t]*/;

/** `<p>Context: a\nDecision: b</p>` -> one paragraph per field, the label in <strong>. */
function splitDecisionFields(html) {
  return html.replace(/<p>([\s\S]*?)<\/p>/g, (m, inner) => {
    const lines = inner.split('\n');
    if (!lines.some((l) => DECISION_FIELDS.test(l))) return m;
    const paragraphs = [];
    for (const line of lines) {
      const label = DECISION_FIELDS.exec(line);
      if (label) paragraphs.push(`<p><strong>${label[1]}:</strong>${line.slice(label[0].length) ? ` ${line.slice(label[0].length).trim()}` : ''}`);
      else if (paragraphs.length) paragraphs[paragraphs.length - 1] += ` ${line.trim()}`;
      else paragraphs.push(`<p>${line}`);
    }
    return paragraphs.map((p) => `${p}</p>`).join('\n');
  });
}

const CALLOUT = {
  note: '#3b82f6', info: '#3b82f6', todo: '#3b82f6', tip: '#14b8a6', success: '#22c55e', question: '#eab308',
  warning: '#f59e0b', danger: '#ef4444', bug: '#ef4444', example: '#8b5cf6', quote: '#9ca3af', abstract: '#06b6d4',
};

function postProcess(html, dev = false, rel = '') {
  html = html.replace(/<blockquote>\s*<p>\[!([a-z-]+)\]([+-]?)[ \t]*([^\n<]*)(\n|<\/p>)/gi, (m, type, _fold, title, end) => {
    stats.callouts++;
    const t = type.toLowerCase();
    const color = CALLOUT[t] ?? CALLOUT.note;
    const head = `<strong>${title.trim() || t[0].toUpperCase() + t.slice(1)}</strong>`;
    return `<blockquote class="callout" data-callout="${t}" style="border-left: 4px solid ${color}; background-color: ${color}1a; padding: 0.4em 0.8em;">\n<p>${head}${end === '\n' ? '<br>\n' : '</p>'}`;
  });
  if (dev) return rel.endsWith('/DECISIONS.md') || rel === 'DECISIONS.md' ? splitDecisionFields(html) : html;
  html = html.replace(/<li>(\s*<p>)?\[([ xX])\] /g, (m, p, c) => {
    stats.checkboxes++;
    return `<li>${p ?? ''}<input type="checkbox"${c === ' ' ? '' : ' checked'}> `;
  });
  return html;
}

const META_NAME = { tags: 'keywords', updated: 'modified' };
const metaValue = (v) => (Array.isArray(v) ? v.map(metaValue).join(', ') : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'object' && v ? JSON.stringify(v) : String(v ?? ''));

function convert(rel) {
  let text = fs.readFileSync(path.join(src, rel), 'utf8').replace(/^﻿/, '');
  let fm = {};
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (fmMatch) {
    fm = YAML.parse(fmMatch[1]) ?? {};
    text = text.slice(fmMatch[0].length);
  }
  const h1 = /^#\s+(.+)$/m.exec(text)?.[1]?.trim();
  const title = fm.title ? String(fm.title) : h1 ?? path.posix.basename(rel, '.md');
  const metas = [];
  for (const [key, value] of Object.entries(fm)) {
    if (key === 'title') continue;
    const content = metaValue(value);
    if (content) metas.push(`  <meta name="${escAttr(META_NAME[key] ?? key)}" content="${escAttr(content)}">`);
  }
  const dev = DEV_NOTE.test(rel);
  // A field line right after the Rejected list would be swallowed by its last item; a blank line before every field keeps them apart.
  if (dev && rel.endsWith('/DECISIONS.md')) text = text.replace(/^(?=(?:Context|Decision|Rejected|Consequences|Tasks):)/gm, '\n');
  const body = postProcess((dev ? devMd : md).render(text, { rel }), dev, rel);
  if (dev) stats.devNotes++;
  const doc = [
    '<!DOCTYPE html>', '<html lang="cs">', '<head>', '  <meta charset="utf-8">', `  <title>${esc(title)}</title>`,
    ...metas, '  <meta name="generator" content="notwik">', '</head>', '<body>', body.trimEnd(), '</body>', '</html>', '',
  ].join('\n');
  const out = path.join(dest, rel.replace(/\.md$/i, '.html'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, doc, 'utf8');
  stats.notes++;
}

function convertCategory(rel) {
  const usage = YAML.parse(fs.readFileSync(path.join(src, rel), 'utf8'))?.usage;
  if (typeof usage !== 'string' || !usage.trim()) return;
  const out = path.join(dest, path.posix.dirname(rel), '.notwik-folder.yaml');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, YAML.stringify({ description: usage.trim() }), 'utf8');
  stats.folderTexts++;
}

notes.forEach(convert);
categories.forEach(convertCategory);
console.log(JSON.stringify({
  notes: stats.notes, devNotes: stats.devNotes, folderTexts: stats.folderTexts, links: stats.links, callouts: stats.callouts, checkboxes: stats.checkboxes,
  skippedNonMd: skipped, unresolvedTargets: Object.fromEntries([...stats.unresolved].sort((a, b) => b[1] - a[1])),
}, null, 1));
