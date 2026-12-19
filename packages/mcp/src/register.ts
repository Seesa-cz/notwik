// The notwik_* MCP tools over a NotwikTools, shared by the stdio and the HTTP mode (D44, D49).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { version } from '../package.json';
import type { NotwikTools } from './tools';
import type { UsageContext } from './usage-log';

export const NOTWIK_INSTRUCTIONS = [
  'notwik is a structured knowledge base accessed exclusively through its `notwik_*` MCP tools (never search or edit backing files directly).',
  '- Formats & permissions: All items (.html documents and read-only .md notes) can be searched and read. Writes apply only to .html documents within writable categories.',
  '- Categories: Documents are organized in hierarchical categories (`projects/<slug>`, `solutions`, `reference`, …). Call `notwik_categories` before creating or moving a document. Writing into an undescribed category is refused — create or describe the category first via `notwik_set_category`.',
  '- Searching: Check `notwik_status` to see if semantic search is active. Prefer `mode: "hybrid"` (or `"semantic"`) for natural-language queries when enabled; use `mode: "fulltext"` (every word must match) when semantic search is off, for exact identifiers, or for `semanticExcluded` categories. `tags` defaults to OR matching (`tag_mode: "and"` requires all listed tags).',
  '- Reading & writing HTML: `notwik_read` returns metadata (`title`, `tags`, `properties`) separately from `content` (the inner HTML of `<body>` only). Pass only `<body>` inner HTML to `notwik_create`, `notwik_write`, and `notwik_patch`, following the notwik HTML profile (`nw-<color>`, `nw-bg-<color>`, `nw-note`/`nw-warn`/`nw-ok`/`nw-bad`; no `<head>`, `<style>`, scripts, or inline colors). Check existing documents before `notwik_create` (duplicate titles create `<Title> 2.html`). Update metadata via `notwik_set_properties`.',
  '- Project dev history: Stored in `<write scope>/projects/<slug>/dev/{STATUS,TASK,PROGRESS,DECISIONS}.html` (`<slug>` = lowercase project name). Manage `TASK`, `PROGRESS`, `DECISIONS` only via `notwik_dev_task`, `notwik_dev_log`, `notwik_dev_decision`; update `STATUS.html` as a current-state snapshot via `notwik_write`.',
].join('\n');

const READ_ONLY = { readOnlyHint: true, destructiveHint: false } as const;
const ADDITIVE = { readOnlyHint: false, destructiveHint: false } as const;
const IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true } as const;

/** `readOnly`: only the reading tools are offered (a token with that scope, T200). */
export function buildServer(tools: NotwikTools, usage: UsageContext = {}, readOnly = false): McpServer {
  const instructions = readOnly ? `${NOTWIK_INSTRUCTIONS}\n- This connection is read only: the tools that change documents are not available.` : NOTWIK_INSTRUCTIONS;
  const server = new McpServer({ name: 'notwik', version }, { instructions });
  /** Runs a tool and returns its result as JSON text; an error becomes a tool error the agent can read. Every call goes to the usage log (D52). */
  const respond = async (tool: string, args: Record<string, unknown>, run: () => Promise<unknown>) => {
    const started = performance.now();
    const logCall = (answer: string, value?: unknown, error?: string) =>
      usage.log?.record({ tool, args, ms: performance.now() - started, answer, value, error, client: usage.client ?? server.server.getClientVersion()?.name });
    try {
      const value = await run();
      const text = JSON.stringify(value);
      logCall(text, value);
      return { content: [{ type: 'text' as const, text }] };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      logCall(message, undefined, message);
      return { isError: true, content: [{ type: 'text' as const, text: message }] };
    }
  };

  server.registerTool('notwik_list', {
    description: 'List documents (path, title, tags), optionally limited to a category and its subcategories. Documents are .html; .md notes (Markdown) are listed too and are read only.',
    annotations: READ_ONLY,
    inputSchema: { category: z.string().optional().describe("Category path, e.g. 'projects/x'") },
  }, ({ category }) => respond('notwik_list', { category }, () => tools.list(category)));

  server.registerTool('notwik_categories', {
    description: 'Categories at and below `category` (default: all categories, root shown as "") with their description — what belongs in the category — and the number of documents directly in each; `semanticExcluded` marks categories (with their subcategories) left out of semantic search. Always check this before choosing where to create or move a document.',
    annotations: READ_ONLY,
    inputSchema: { category: z.string().optional().describe("Category path, e.g. 'projects'") },
  }, ({ category }) => respond('notwik_categories', { category }, () => tools.categories(category)));

  server.registerTool('notwik_read', {
    description: 'Read a document: `content` contains only the body (the inner HTML of <body> for .html documents, or the Markdown body without frontmatter for .md notes), while `title`, `tags` and `properties` carry the metadata. A long body can be read in parts: `offset` is the first line (1-based; negative = from the end, -30 = the last 30 lines), `limit` the number of lines; `total_lines` gives the body length.',
    annotations: READ_ONLY,
    inputSchema: {
      path: z.string().describe("Document path, e.g. 'projects/x/Plan.html'"),
      offset: z.number().int().optional(),
      limit: z.number().int().min(0).optional(),
    },
  }, ({ path, offset, limit }) => respond('notwik_read', { path, offset, limit }, () => tools.read(path, offset, limit)));

  server.registerTool('notwik_search', {
    description: "Search documents. `mode` 'fulltext' (default): every word must match, title and tags rank higher. 'semantic': by meaning; 'hybrid': meaning and words — both need semantic search enabled and return an error when it is off, and they skip categories marked `semanticExcluded` in `notwik_categories` (fulltext finds those). Optionally filtered by `tags` (`tag_mode` 'or' = any tag matches [default], 'and' = all tags must match) and `category`; `k` = number of hits (default 20, at most 100). Without a query, fulltext lists documents matching `tags` and `category`.",
    annotations: READ_ONLY,
    inputSchema: {
      query: z.string().optional(),
      tags: z.array(z.string()).optional(),
      tag_mode: z.enum(['or', 'and']).optional(),
      mode: z.enum(['fulltext', 'semantic', 'hybrid']).optional(),
      category: z.string().optional().describe("Category path, e.g. 'projects/x'"),
      k: z.number().int().min(1).max(100).optional(),
    },
  }, ({ query, tags, tag_mode, mode, category, k }) => respond('notwik_search', { query, tags, tag_mode, mode, category, k }, async () => ({
    hits: await tools.search(query, tags, mode, category, k, tag_mode),
    indexing: tools.indexingNote() ?? undefined,
  })));

  server.registerTool('notwik_tags', {
    description: 'Tags with the number of documents using them, alphabetical. Narrow them with `prefix` (case and accents ignored) or keep only the `limit` most used.',
    annotations: READ_ONLY,
    inputSchema: {
      prefix: z.string().optional(),
      limit: z.number().int().min(1).optional(),
    },
  }, ({ prefix, limit }) => respond('notwik_tags', { prefix, limit }, () => tools.tags(prefix, limit)));

  server.registerTool('notwik_status', {
    description: 'State of the indexes: number of documents and, for semantic search, whether it is enabled and how many documents are still pending.',
    annotations: READ_ONLY,
    inputSchema: {},
  }, () => respond('notwik_status', {}, async () => tools.status()));

  server.registerTool('notwik_links', {
    description: 'Links of a document: targets it links to, documents linking to it (backlinks) and broken links pointing to missing targets.',
    annotations: READ_ONLY,
    inputSchema: { path: z.string().describe("Document path, e.g. 'projects/x/Plan.html'") },
  }, ({ path }) => respond('notwik_links', { path }, () => tools.links(path)));

  // Reading ends here; every tool below changes something.
  if (readOnly) return server;

  server.registerTool('notwik_set_category', {
    description: 'Create a category or update its description (what belongs in it) within the writable scope; `description` must not be empty.',
    annotations: IDEMPOTENT,
    inputSchema: {
      category: z.string().describe("Category path, e.g. 'projects/x'; '' = root category"),
      description: z.string().describe('What documents belong in this category'),
    },
  }, ({ category, description }) => respond('notwik_set_category', { category, description }, () => tools.setCategory(category, description)));

  server.registerTool('notwik_reindex', {
    description: 'Rebuild the fulltext index and bring the semantic index up to date (in the background). Use only when the index seems out of step.',
    annotations: IDEMPOTENT,
    inputSchema: {},
  }, () => respond('notwik_reindex', {}, () => tools.reindex()));

  const PROFILE = 'Body is the inner HTML of <body> only (never include <!DOCTYPE>, <html>, <head> or <body> tags), following the notwik profile: colors only as palette classes (nw-<name> text, nw-bg-<name> highlight; names: black white gray brown red orange amber yellow lime green teal cyan sky blue indigo purple magenta pink), blocks nw-note/nw-warn/nw-ok/nw-bad, no scripts, no <style>, no inline colors. Never rely on color alone: add a word or <strong>. The reply lists profile issues and what was auto-fixed.';

  server.registerTool('notwik_create', {
    description: `Create a document in an existing described category (define new categories first with notwik_set_category). Duplicate titles in the same category get a number suffix. ${PROFILE}`,
    annotations: ADDITIVE,
    inputSchema: {
      title: z.string(),
      category: z.string().optional().describe('Target category path; default: root of the writable scope'),
      body: z.string().optional(),
      tags: z.array(z.string()).optional(),
      author: z.string().optional(),
      status: z.string().optional(),
    },
  }, ({ title, category, body, tags, author, status }) => respond('notwik_create', { title, category, body, tags, author, status }, () => tools.create(category ?? tools.writeDir, title, body, tags, author, status)));

  server.registerTool('notwik_write', {
    description: `Replace the body of an existing document; title, tags and properties stay unchanged. Markdown (.md) notes are read only. ${PROFILE}`,
    annotations: DESTRUCTIVE,
    inputSchema: { path: z.string(), body: z.string() },
  }, ({ path, body }) => respond('notwik_write', { path, body }, () => tools.write(path, body)));

  server.registerTool('notwik_set_properties', {
    description: 'Change title, tags, status or author of a document; omitted values stay unchanged, an empty string clears status or author. Markdown (.md) notes are read only.',
    annotations: DESTRUCTIVE,
    inputSchema: { path: z.string(), title: z.string().optional(), tags: z.array(z.string()).optional(), status: z.string().optional(), author: z.string().optional() },
  }, ({ path, ...changes }) => respond('notwik_set_properties', { path, ...changes }, () => tools.setProperties(path, changes)));

  server.registerTool('notwik_patch', {
    description: 'Replace a substring in the body of a document: `old` must occur exactly once in the body HTML returned by `notwik_read` (else an error reports how often; include surrounding context, or set `replace_all`). The result is validated against the notwik HTML profile.',
    annotations: DESTRUCTIVE,
    inputSchema: { path: z.string(), old: z.string(), new: z.string(), replace_all: z.boolean().optional() },
  }, ({ path, old, new: replacement, replace_all }) => respond('notwik_patch', { path, old, new: replacement, replace_all }, () => tools.patch(path, old, replacement, replace_all)));

  server.registerTool('notwik_move', {
    description: 'Move or rename a document: `new_path` is the full new path including `.html` (e.g. `projects/x/Plan.html`), inside a described writable category. Attached images move with it and links in other documents are rewritten. A taken target is refused.',
    annotations: DESTRUCTIVE,
    inputSchema: { path: z.string(), new_path: z.string() },
  }, ({ path, new_path }) => respond('notwik_move', { path, new_path }, () => tools.move(path, new_path)));

  server.registerTool('notwik_delete', {
    description: 'Delete a document: it is moved (with its attached images) to the knowledge base trash (recoverable by the user, never permanently erased) and disappears from listing and search. The reply lists documents whose links to it are now broken.',
    annotations: DESTRUCTIVE,
    inputSchema: { path: z.string() },
  }, ({ path }) => respond('notwik_delete', { path }, () => tools.delete(path)));

  const SLUG = z.string().describe('Project slug = lowercase project directory name; dev history lives in `<write scope>/projects/<slug>/dev/{STATUS,TASK,PROGRESS,DECISIONS}.html` (created when missing)');

  server.registerTool('notwik_dev_task', {
    description: "Add a task or change its state in the project's TASK document. Without `id`: adds `[ ] T<next>` from `description` (+ `ac` = acceptance criteria) and returns the ID. With `id`: sets `state`: `' '` todo, `'~'` in progress, `'!'` blocked (needs `reason`), `'x'` done, `'-'` cancelled (needs `reason` or `decision`). `decision` links a `D<n>`.",
    annotations: ADDITIVE,
    inputSchema: {
      project: SLUG, id: z.string().optional(), description: z.string().optional(), ac: z.array(z.string()).optional(),
      state: z.string().optional(), reason: z.string().optional(), decision: z.string().optional(),
    },
  }, ({ project, ...o }) => respond('notwik_dev_task', { project, ...o }, () => tools.devTask(project, o)));

  server.registerTool('notwik_dev_log', {
    description: "Append a row to the project's PROGRESS document under today's date. `tasks` must exist in TASK; `summary` = one sentence, what was done; `implementation` = files + change, commit hash, `D<n>` link, one line.",
    annotations: ADDITIVE,
    inputSchema: { project: SLUG, tasks: z.array(z.string()), summary: z.string(), implementation: z.string() },
  }, ({ project, tasks, summary, implementation }) => respond('notwik_dev_log', { project, tasks, summary, implementation }, () => tools.devLog(project, tasks, summary, implementation)));

  server.registerTool('notwik_dev_decision', {
    description: "Record a design decision in the project's DECISIONS document, or change its status. Without `id`: new `D<next>` (`title`, `context` and `decision` required), returns the ID; `rejected` = alternatives not chosen, each `'Option — why not'`; status `'rejected'` = approach tried and abandoned. With `id`: only sets `status` (`accepted`, `rejected`, `'superseded by D<n>'`).",
    annotations: ADDITIVE,
    inputSchema: {
      project: SLUG, id: z.string().optional(), title: z.string().optional(), context: z.string().optional(), decision: z.string().optional(),
      rejected: z.array(z.string()).optional(), consequences: z.string().optional(), tasks: z.array(z.string()).optional(), status: z.string().optional(),
    },
  }, ({ project, ...o }) => respond('notwik_dev_decision', { project, ...o }, () => tools.devDecision(project, o)));
  return server;
}
