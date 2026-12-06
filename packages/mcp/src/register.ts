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
    description: 'List notes (path, title, tags), optionally only below a folder of the DocRoot.',
    inputSchema: { dir: z.string().optional().describe("DocRoot-relative folder, e.g. 'projects/x'") },
  }, ({ dir }) => respond('notwik_list', { dir }, () => tools.list(dir)));

  server.registerTool('notwik_read', {
    description: 'Read a note: the HTML file plus title, tags and properties. A long note can be read in parts: offset is the first line (1-based; negative = from the end, -30 = the last 30 lines), limit the number of lines; total_lines says how long the note is.',
    inputSchema: {
      path: z.string().describe("DocRoot-relative path, e.g. 'projects/x/Plan.html'"),
      offset: z.number().int().optional(),
      limit: z.number().int().min(0).optional(),
    },
  }, ({ path, offset, limit }) => respond('notwik_read', { path, offset, limit }, () => tools.read(path, offset, limit)));

  server.registerTool('notwik_search', {
    description: "Search notes. mode 'fulltext' (default): every word must match, title and tags rank higher. 'semantic': by meaning; 'hybrid': meaning and words — both need the optional notwik-semantic service and return an error when it is off. Optionally limited to tags (all must match) and to a folder (dir); k = number of hits (default 20, at most 100). Without a query, fulltext lists the notes matching tags and dir.",
    inputSchema: {
      query: z.string().optional(),
      tags: z.array(z.string()).optional(),
      mode: z.enum(['fulltext', 'semantic', 'hybrid']).optional(),
      dir: z.string().optional().describe("DocRoot-relative folder, e.g. 'projects/x'"),
      k: z.number().int().min(1).max(100).optional(),
    },
  }, ({ query, tags, mode, dir, k }) => respond('notwik_search', { query, tags, mode, dir, k }, async () => ({ hits: await tools.search(query, tags, mode, dir, k), indexing: tools.indexingNote() ?? undefined })));

  server.registerTool('notwik_tags', {
    description: 'All tags with the number of notes using them.',
    inputSchema: {},
  }, () => respond('notwik_tags', {}, () => tools.tags()));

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
    description: `Replace the body of an existing note; title, tags and properties stay. ${PROFILE}`,
    inputSchema: { path: z.string(), body: z.string() },
  }, ({ path, body }) => respond('notwik_write', { path, body }, () => tools.write(path, body)));

  server.registerTool('notwik_set_properties', {
    description: 'Change title, tags, status or author of a note; omitted values stay, an empty string clears status or author.',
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
  return server;
}
