// Headless notwik MCP server (stdio): the notwik_* tools over a DocRoot folder, no GUI needed (D44).
// Usage: node notwik-mcp.mjs <DocRoot>   (or NOTWIK_DOCROOT=<DocRoot>)
import './dom';
import { readFileSync } from 'node:fs';
import { HttpSemanticIndex, NullSemanticIndex } from '@notwik/core';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { NodeStorage } from './node-storage';
import { NotwikTools } from './tools';

const root = process.argv[2] ?? process.env.NOTWIK_DOCROOT;
if (!root) {
  console.error('Usage: notwik-mcp <DocRoot>  (or set NOTWIK_DOCROOT)');
  process.exit(2);
}

// Semantic search is on when a token is given (NOTWIK_SEMANTIC_TOKEN or NOTWIK_SEMANTIC_TOKEN_FILE); the service URL defaults to the sidecar's.
const tokenFile = process.env.NOTWIK_SEMANTIC_TOKEN_FILE;
const semanticToken = process.env.NOTWIK_SEMANTIC_TOKEN ?? (tokenFile ? readFileSync(tokenFile, 'utf8').trim() : '');
const semantic = semanticToken ? new HttpSemanticIndex(process.env.NOTWIK_SEMANTIC_URL ?? 'http://127.0.0.1:7731', semanticToken) : new NullSemanticIndex();
const tools = new NotwikTools(new NodeStorage(root), semantic);
const server = new McpServer({ name: 'notwik', version: '0.1.0' });

/** Runs a tool and returns its result as JSON text; an error becomes a tool error the agent can read. */
const respond = async (run: () => Promise<unknown>) => {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await run(), null, 2) }] };
  } catch (e) {
    return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] };
  }
};

server.registerTool('notwik_list', {
  description: 'List notes (path, title, tags), optionally only below a folder of the DocRoot.',
  inputSchema: { dir: z.string().optional().describe("DocRoot-relative folder, e.g. 'projects/x'") },
}, ({ dir }) => respond(() => tools.list(dir)));

server.registerTool('notwik_read', {
  description: 'Read a note: the whole HTML file plus title, tags and properties.',
  inputSchema: { path: z.string().describe("DocRoot-relative path, e.g. 'projects/x/Plan.html'") },
}, ({ path }) => respond(() => tools.read(path)));

server.registerTool('notwik_search', {
  description: "Search notes. mode 'fulltext' (default): every word must match, title and tags rank higher. 'semantic': by meaning; 'hybrid': meaning and words — both need the optional notwik-semantic service and return an error when it is off. Optionally limited to tags.",
  inputSchema: { query: z.string(), tags: z.array(z.string()).optional(), mode: z.enum(['fulltext', 'semantic', 'hybrid']).optional() },
}, ({ query, tags, mode }) => respond(() => tools.search(query, tags, mode)));

server.registerTool('notwik_links', {
  description: 'Links of a note: files it links to, notes linking to it (backlinks) and links that point to missing files.',
  inputSchema: { path: z.string() },
}, ({ path }) => respond(() => tools.links(path)));

const PROFILE = 'Body is the HTML inside <body>, following the notwik profile: colors only as palette classes (nw-<name> text, nw-bg-<name> highlight; names: black white gray brown red orange amber yellow lime green teal cyan sky blue indigo purple magenta pink), blocks nw-note/nw-warn/nw-ok/nw-bad, no scripts, no <style>, no inline colors. Never rely on color alone: add a word or <strong>. The reply lists issues and what was fixed.';

server.registerTool('notwik_create', {
  description: `Create a note. ${PROFILE}`,
  inputSchema: {
    title: z.string(),
    dir: z.string().optional().describe('DocRoot-relative folder; default: the DocRoot itself'),
    body: z.string().optional(),
    tags: z.array(z.string()).optional(),
    author: z.string().optional(),
  },
}, ({ title, dir, body, tags, author }) => respond(() => tools.create(dir ?? '', title, body, tags, author)));

server.registerTool('notwik_write', {
  description: `Replace the body of an existing note; title, tags and properties stay. ${PROFILE}`,
  inputSchema: { path: z.string(), body: z.string() },
}, ({ path, body }) => respond(() => tools.write(path, body)));

server.registerTool('notwik_set_properties', {
  description: 'Change title, tags, status or author of a note; omitted values stay, an empty string clears status or author.',
  inputSchema: { path: z.string(), title: z.string().optional(), tags: z.array(z.string()).optional(), status: z.string().optional(), author: z.string().optional() },
}, ({ path, ...changes }) => respond(() => tools.setProperties(path, changes)));

await server.connect(new StdioServerTransport());
