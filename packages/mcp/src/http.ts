// Streamable-HTTP mode of the MCP server: a long-running daemon on 127.0.0.1 (D49). Stateless: every request gets its own
// McpServer over the one shared NotwikTools, so the index lives as long as the process.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildServer } from './register';
import type { NotwikTools } from './tools';
import type { UsageLog } from './usage-log';

export const DEFAULT_PORT = 7732;
const HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Only loopback names: a web page cannot reach the daemon through DNS rebinding. */
export function hostAllowed(host: string | undefined): boolean {
  return host !== undefined && HOSTS.has(host.replace(/:\d+$/, '').toLowerCase());
}

const MAX_BODY = 32 * 1024 * 1024;

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error('request too large');
    chunks.push(chunk as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest();

/** `token`: every request to /mcp must carry it as `Authorization: Bearer <token>`; without one any local program may connect (T202). */
export function startHttp(tools: NotwikTools, port = DEFAULT_PORT, log?: UsageLog, token?: string): Promise<Server> {
  const expected = token ? sha256(`Bearer ${token}`) : null;
  const http = createServer(async (req, res) => {
    const reply = (status: number, text: string) => res.writeHead(status, { 'content-type': 'text/plain' }).end(text);
    if (!hostAllowed(req.headers.host) || req.headers.origin) return reply(403, 'Forbidden');
    const path = (req.url ?? '').split('?')[0];
    if (path === '/health') return reply(200, 'ok');
    if (path !== '/mcp') return reply(404, 'Not found');
    if (expected && !timingSafeEqual(sha256(req.headers.authorization ?? ''), expected)) {
      res.setHeader('www-authenticate', 'Bearer');
      return reply(401, 'Access token needed: copy it in the notwik settings, section MCP server');
    }
    if (req.method !== 'POST') return reply(405, 'Only POST is supported (stateless server)');
    try {
      const body = await readJson(req);
      const server = buildServer(tools, { log, client: String(req.headers['user-agent'] ?? '') });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => void transport.close().then(() => server.close()));
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      if (!res.headersSent) reply(400, e instanceof Error ? e.message : String(e));
    }
  });
  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, '127.0.0.1', () => resolve(http));
  });
}
