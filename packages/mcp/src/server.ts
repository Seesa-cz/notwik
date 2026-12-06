// Headless notwik MCP server (stdio): the notwik_* tools over a DocRoot folder, no GUI needed (D44).
// Usage: node notwik-mcp.mjs <DocRoot>   (or NOTWIK_DOCROOT=<DocRoot>)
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

const tools = new NotwikTools(new NodeStorage(root));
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
  description: 'Fulltext search over notes (every word must match; title and tags rank higher), optionally limited to tags.',
  inputSchema: { query: z.string(), tags: z.array(z.string()).optional() },
}, ({ query, tags }) => respond(() => tools.search(query, tags)));

server.registerTool('notwik_links', {
  description: 'Links of a note: files it links to, notes linking to it (backlinks) and links that point to missing files.',
  inputSchema: { path: z.string() },
}, ({ path }) => respond(() => tools.links(path)));

await server.connect(new StdioServerTransport());
