// The notwik_* MCP tools over a NotwikTools, shared by the stdio and the HTTP mode (D44, D49).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { NotwikTools } from './tools';
import type { UsageContext } from './usage-log';

export function buildServer(tools: NotwikTools, usage: UsageContext = {}): McpServer {
  const server = new McpServer({ name: 'notwik', version: '0.1.0' });
  /** Runs a tool and returns its result as JSON text; an error becomes a tool error the agent can read. Every call goes to the usage log (D52). */
  const respond = async (tool: string, args: Record<string, unknown>, run: () => Promise<unknown>) => {
    const started = performance.now();
    const logCall = (answer: string, value?: unknown, error?: string) =>
      usage.log?.record({ tool, args, ms: performance.now() - started, answer, value, error, client: usage.client ?? server.server.getClientVersion()?.name });
    try {
      const value = await run();
      const text = JSON.stringify(value, null, 2);
      logCall(text, value);
      return { content: [{ type: 'text' as const, text }] };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      logCall(message, undefined, message);
      return { isError: true, content: [{ type: 'text' as const, text: message }] };
    }
  };

  server.registerTool('notwik_list', {
    description: 'List notes (path, title, tags), optionally only below a folder of the DocRoot. Notes are .html files; .md files (Markdown) are listed too and are read only.',
    inputSchema: { dir: z.string().optional().describe("DocRoot-relative folder, e.g. 'projects/x'") },
  }, ({ dir }) => respond('notwik_list', { dir }, () => tools.list(dir)));

  server.registerTool('notwik_folders', {
    description: 'Folders at and below dir (default: the whole DocRoot, shown as path "") with their description — what belongs in the folder — and the number of notes directly in each; semanticExcluded marks folders (with their subfolders) left out of the semantic search. Check it before choosing where to create a note.',
    inputSchema: { dir: z.string().optional().describe("DocRoot-relative folder, e.g. 'projects'") },
  }, ({ dir }) => respond('notwik_folders', { dir }, () => tools.folders(dir)));

  server.registerTool('notwik_set_folder_description', {
    description: 'Set the description of an existing folder (what belongs in it), only inside the write folder; an empty text removes it.',
    inputSchema: {
      dir: z.string().describe("DocRoot-relative folder, e.g. 'projects/x'; '' = the DocRoot"),
      text: z.string(),
    },
  }, ({ dir, text }) => respond('notwik_set_folder_description', { dir, text }, () => tools.setFolderDescription(dir, text)));

  server.registerTool('notwik_read', {
    description: 'Read a note: the HTML file (for a .md note the Markdown source with its frontmatter) plus title, tags and properties. A long note can be read in parts: offset is the first line (1-based; negative = from the end, -30 = the last 30 lines), limit the number of lines; total_lines says how long the note is.',
    inputSchema: {
      path: z.string().describe("DocRoot-relative path, e.g. 'projects/x/Plan.html'"),
      offset: z.number().int().optional(),
      limit: z.number().int().min(0).optional(),
    },
  }, ({ path, offset, limit }) => respond('notwik_read', { path, offset, limit }, () => tools.read(path, offset, limit)));

  server.registerTool('notwik_search', {
    description: "Search notes. mode 'fulltext' (default): every word must match, title and tags rank higher. 'semantic': by meaning; 'hybrid': meaning and words — both need the optional notwik-semantic service and return an error when it is off, and they skip folders marked semanticExcluded in notwik_folders (fulltext finds those). Optionally limited to tags (all must match) and to a folder (dir); k = number of hits (default 20, at most 100). Without a query, fulltext lists the notes matching tags and dir.",
    inputSchema: {
      query: z.string().optional(),
      tags: z.array(z.string()).optional(),
      mode: z.enum(['fulltext', 'semantic', 'hybrid']).optional(),
      dir: z.string().optional().describe("DocRoot-relative folder, e.g. 'projects/x'"),
      k: z.number().int().min(1).max(100).optional(),
    },
  }, ({ query, tags, mode, dir, k }) => respond('notwik_search', { query, tags, mode, dir, k }, async () => ({ hits: await tools.search(query, tags, mode, dir, k), indexing: tools.indexingNote() ?? undefined })));

  server.registerTool('notwik_tags', {
    description: 'Tags with the number of notes using them, alphabetical. There can be hundreds: narrow them with prefix (case and accents ignored) or keep only the limit most used.',
    inputSchema: {
      prefix: z.string().optional(),
      limit: z.number().int().min(1).optional(),
    },
  }, ({ prefix, limit }) => respond('notwik_tags', { prefix, limit }, () => tools.tags(prefix, limit)));

  server.registerTool('notwik_reindex', {
    description: 'Rebuild the fulltext index from the files and bring the semantic index up to date (in the background). Use it when the index seems out of step with the folder.',
    inputSchema: {},
  }, () => respond('notwik_reindex', {}, () => tools.reindex()));

  server.registerTool('notwik_status', {
    description: 'State of the indexes: number of notes and, for the semantic service, whether it is enabled and how many notes it still has to take over.',
    inputSchema: {},
  }, () => respond('notwik_status', {}, async () => tools.status()));

  server.registerTool('notwik_links', {
    description: 'Links of a note: files it links to, notes linking to it (backlinks) and links that point to missing files.',
    inputSchema: { path: z.string() },
  }, ({ path }) => respond('notwik_links', { path }, () => tools.links(path)));

  const PROFILE = 'Body is the HTML inside <body>, following the notwik profile: colors only as palette classes (nw-<name> text, nw-bg-<name> highlight; names: black white gray brown red orange amber yellow lime green teal cyan sky blue indigo purple magenta pink), blocks nw-note/nw-warn/nw-ok/nw-bad, no scripts, no <style>, no inline colors. Never rely on color alone: add a word or <strong>. The reply lists issues and what was fixed.';

  server.registerTool('notwik_create', {
    description: `Create a note. ${PROFILE}`,
    inputSchema: {
      title: z.string(),
      dir: z.string().optional().describe('DocRoot-relative folder; default: the folder writes are limited to (the DocRoot itself unless limited)'),
      body: z.string().optional(),
      tags: z.array(z.string()).optional(),
      author: z.string().optional(),
    },
  }, ({ title, dir, body, tags, author }) => respond('notwik_create', { title, dir, body, tags, author }, () => tools.create(dir ?? tools.writeDir, title, body, tags, author)));

  server.registerTool('notwik_write', {
    description: `Replace the body of an existing note; title, tags and properties stay. Markdown (.md) notes are read only. ${PROFILE}`,
    inputSchema: { path: z.string(), body: z.string() },
  }, ({ path, body }) => respond('notwik_write', { path, body }, () => tools.write(path, body)));

  server.registerTool('notwik_set_properties', {
    description: 'Change title, tags, status or author of a note; omitted values stay, an empty string clears status or author. Markdown (.md) notes are read only.',
    inputSchema: { path: z.string(), title: z.string().optional(), tags: z.array(z.string()).optional(), status: z.string().optional(), author: z.string().optional() },
  }, ({ path, ...changes }) => respond('notwik_set_properties', { path, ...changes }, () => tools.setProperties(path, changes)));
  server.registerTool('notwik_patch', {
    description: `Replace text in the body of a note: old must occur exactly once in the HTML that notwik_read shows (else an error says how often; add surrounding text, or set replace_all). The result is checked against the notwik profile like a write.`,
    inputSchema: { path: z.string(), old: z.string(), new: z.string(), replace_all: z.boolean().optional() },
  }, ({ path, old, new: replacement, replace_all }) => respond('notwik_patch', { path, old, new: replacement, replace_all }, () => tools.patch(path, old, replacement, replace_all)));

  server.registerTool('notwik_move', {
    description: 'Move or rename a note: new_path is the whole new DocRoot-relative path including the file name (e.g. projects/x/Plan.html). Its assets folder goes with it and links in other notes are rewritten. A taken target is refused.',
    inputSchema: { path: z.string(), new_path: z.string() },
  }, ({ path, new_path }) => respond('notwik_move', { path, new_path }, () => tools.move(path, new_path)));

  server.registerTool('notwik_delete', {
    description: 'Delete a note: it is moved (with its assets folder) to .notwik-trash/<time>/ inside the DocRoot, never erased; it disappears from listing and search. The reply lists the notes whose links to it are now broken.',
    inputSchema: { path: z.string() },
  }, ({ path }) => respond('notwik_delete', { path }, () => tools.delete(path)));
  const SLUG = z.string().describe('Project slug = lowercase project directory name; the notes are <write folder>/projects/<slug>/dev/{STATUS,TASK,PROGRESS,DECISIONS}.html (created when missing)');

  server.registerTool('notwik_dev_task', {
    description: "Add a task or change its state in the project's TASK note. Without id: adds '[ ] T<next>' from description (+ ac = acceptance criteria) and returns the ID. With id: sets state: ' ' todo, '~' in progress, '!' blocked (needs reason), 'x' done, '-' cancelled (needs reason or decision). decision links a D<n>.",
    inputSchema: {
      project: SLUG, id: z.string().optional(), description: z.string().optional(), ac: z.array(z.string()).optional(),
      state: z.string().optional(), reason: z.string().optional(), decision: z.string().optional(),
    },
  }, ({ project, ...o }) => respond('notwik_dev_task', { project, ...o }, () => tools.devTask(project, o)));

  server.registerTool('notwik_dev_log', {
    description: "Append a row to the project's PROGRESS note under today's date. tasks must exist in TASK; summary = one sentence, what was done; implementation = files + change, commit hash, D<n> link, one line.",
    inputSchema: { project: SLUG, tasks: z.array(z.string()), summary: z.string(), implementation: z.string() },
  }, ({ project, tasks, summary, implementation }) => respond('notwik_dev_log', { project, tasks, summary, implementation }, () => tools.devLog(project, tasks, summary, implementation)));

  server.registerTool('notwik_dev_decision', {
    description: "Record a design decision in the project's DECISIONS note, or change its status. Without id: new D<next> (title, context and decision required), returns the ID; rejected = alternatives not chosen, each 'Option — why not'; status 'rejected' = approach tried and abandoned. With id: only sets status (accepted, rejected, 'superseded by D<n>').",
    inputSchema: {
      project: SLUG, id: z.string().optional(), title: z.string().optional(), context: z.string().optional(), decision: z.string().optional(),
      rejected: z.array(z.string()).optional(), consequences: z.string().optional(), tasks: z.array(z.string()).optional(), status: z.string().optional(),
    },
  }, ({ project, ...o }) => respond('notwik_dev_decision', { project, ...o }, () => tools.devDecision(project, o)));
  return server;
}
