// HTTP side of the web version (T126, D70): the app build, its backend commands, DocRoot change events, DocRoot files for images,
// access tokens, the semantic proxy and MCP. Identity comes from netdock-portal's Remote-User header on every path except /mcp,
// which takes a Bearer token instead; the server must only be reachable through the portal.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { imageTypeOfName, normalizeDocRootPath, type Storage, type StorageChange } from '@notwik/core';
import { resolveInside } from '@notwik/mcp/node-storage';
import { buildServer } from '@notwik/mcp/register';
import type { NotwikTools } from '@notwik/mcp/tools';
import type { UsageLog } from '@notwik/mcp/usage-log';
import { CommandError, fileIndexCache, runCommand, type CommandContext } from './commands';
import { TOKEN_DAYS, type TokenStore } from './tokens';
import type { UserSettingsStore } from './user-settings';

export interface WebOptions {
  storage: Storage;
  /** Folder on disk of the DocRoot (for serving its files). */
  docRootDir: string;
  tools: NotwikTools;
  tokens: TokenStore;
  settings: UserSettingsStore;
  themesDir: string;
  indexFile: string;
  /** Folder of the app's web build (web.html and assets). */
  appDir: string;
  /** Sidecar URL and token; null = no semantic search. */
  semantic: { url: string; token: string } | null;
  /** Used when a request has no Remote-User header (local development only). */
  devUser?: string;
  /** Colours of the web header: 'app' follows the app theme, 'custom' uses the netdock-portal colours. Default 'app'. */
  headerTheme?: HeaderTheme;
  usageLog?: UsageLog;
  fetchImpl?: typeof fetch;
}

export type HeaderTheme = 'app' | 'custom';
export const HEADER_THEMES: readonly HeaderTheme[] = ['app', 'custom'];

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};
/** The same rules as the desktop window (tauri.conf.json); the editor frame inherits them, so event handlers in a note cannot run. */
const APP_CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:", "font-src 'self' data:", "connect-src 'self' blob: data:", "object-src 'none'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');
/** For DocRoot images: an SVG opened on its own is a document, which must not run scripts on the app's origin. */
const IMAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
const MAX_BODY = 32 * 1024 * 1024;

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'request too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const body = await readBody(req);
  if (!body.length) return {};
  try {
    const value = JSON.parse(body.toString('utf8')) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* answered below */ }
  throw new HttpError(400, 'JSON object expected');
}

const send = (res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8') =>
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
const sendJson = (res: ServerResponse, status: number, value: unknown) => send(res, status, JSON.stringify(value), 'application/json');

/** A file below `root`, or null when `rel` leaves it. */
function inside(root: string, rel: string): string | null {
  const full = resolve(root, rel);
  return full === root || full.startsWith(root + sep) ? full : null;
}

export function createWebServer(o: WebOptions): Server {
  const clients = new Set<ServerResponse>();
  const fetchImpl = o.fetchImpl ?? fetch;
  const docRootDir = resolve(o.docRootDir);
  const appDir = resolve(o.appDir);
  o.tools.setIndexCache(fileIndexCache(o.indexFile));

  // One shared watcher for all browsers; debounce coalesces atomic write bursts (.tmp + rename).
  let sseTimer: ReturnType<typeof setTimeout> | undefined;
  const pendingPaths = new Set<string>();
  const unwatch = o.storage.watch((change: StorageChange) => {
    for (const p of change.paths) pendingPaths.add(p);
    if (!clients.size) { pendingPaths.clear(); return; }
    clearTimeout(sseTimer);
    sseTimer = setTimeout(() => {
      const data = `event: doc-root-change\ndata: ${JSON.stringify({ kind: 'other', paths: [...pendingPaths] })}\n\n`;
      pendingPaths.clear();
      for (const res of clients) {
        try { res.write(data); } catch { clients.delete(res); }
      }
    }, 60);
  });

  const semanticReady = async () => {
    if (!o.semantic) return false;
    try {
      const r = await fetchImpl(`${o.semantic.url}/health`, { headers: { authorization: `Bearer ${o.semantic.token}` }, signal: AbortSignal.timeout(5000) });
      return r.ok && ((await r.json()) as { ready?: boolean }).ready === true;
    } catch {
      return false;
    }
  };

  const context = (user: string): CommandContext => ({
    user, storage: o.storage, tools: o.tools, settings: o.settings, themesDir: o.themesDir, indexFile: o.indexFile,
    semantic: { configured: o.semantic !== null, ready: semanticReady },
  });

  const userOf = (req: IncomingMessage): { user: string; role: string } => {
    const header = req.headers['remote-user'];
    const user = (Array.isArray(header) ? header[0] : header)?.trim() || o.devUser;
    if (!user) throw new HttpError(401, 'not signed in (no Remote-User from the portal)');
    const groups = req.headers['remote-groups'];
    return { user, role: (Array.isArray(groups) ? groups.join(',') : groups ?? '').trim() };
  };

  /**
   * Changes need what a cross-site form cannot send (a custom header or a JSON body type, both need a CORS preflight this server never
   * grants), so a foreign page cannot act with the portal cookie.
   */
  const checkWrite = (req: IncomingMessage) => {
    const json = String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json');
    if (req.headers['x-requested-with'] !== 'notwik' && !json) throw new HttpError(403, 'missing X-Requested-With: notwik');
  };

  async function mcp(req: IncomingMessage, res: ServerResponse) {
    const auth = req.headers.authorization ?? '';
    const access = auth.startsWith('Bearer ') ? await o.tokens.verify(auth.slice(7).trim()) : null;
    if (!access) {
      res.writeHead(401, { 'content-type': 'text/plain', 'www-authenticate': 'Bearer' }).end('a valid access token is required (Authorization: Bearer <token>)');
      return;
    }
    if (req.method !== 'POST') return send(res, 405, 'Only POST is supported (stateless server)');
    const text = (await readBody(req)).toString('utf8');
    let body: unknown;
    try { body = JSON.parse(text || 'null'); } catch { throw new HttpError(400, 'JSON expected'); }
    const server = buildServer(o.tools, { log: o.usageLog, client: `${access.user} ${String(req.headers['user-agent'] ?? '')}`.trim() }, access.readOnly);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => void transport.close().then(() => server.close()));
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  async function semanticProxy(req: IncomingMessage, res: ServerResponse, rest: string) {
    if (!o.semantic) return send(res, 404, 'semantic search is not configured');
    // The server keeps the index in step (NotwikTools); uploads from browsers would only repeat that work.
    if (rest === '/v1/sync') return sendJson(res, 200, { stale: [], removed: 0 });
    if (rest === '/v1/upsert' || rest === '/v1/remove') return sendJson(res, 200, {});
    if (rest !== '/health' && rest !== '/v1/search') return send(res, 404, 'Not found');
    const body = req.method === 'POST' ? (await readBody(req)).toString('utf8') : undefined;
    const r = await fetchImpl(`${o.semantic.url}${rest}`, {
      method: req.method, body, headers: { 'content-type': 'application/json', authorization: `Bearer ${o.semantic.token}` }, signal: AbortSignal.timeout(30_000),
    });
    send(res, r.status, await r.text(), 'application/json');
  }

  async function serveFile(req: IncomingMessage, res: ServerResponse, file: string | null, csp: string, fallback?: string) {
    let target = file;
    let info = target ? await stat(target).catch(() => null) : null;
    if (!info?.isFile()) {
      target = fallback ?? null;
      info = target ? await stat(target).catch(() => null) : null;
    }
    if (!target || !info?.isFile()) return send(res, 404, 'Not found');
    const type = TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream';
    // Built assets have hashed names; DocRoot images and web.html revalidate cheaply via ETag.
    const immutable = target.startsWith(join(appDir, 'assets') + sep);
    const cache = immutable ? 'public, max-age=31536000, immutable' : 'no-cache';
    const etag = `W/"${info.size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { etag, 'cache-control': cache }).end();
      return;
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': info.size,
      etag,
      'cache-control': cache,
      'x-content-type-options': 'nosniff',
      'content-security-policy': csp,
    });
    // pipeline closes the file also when the client goes away in the middle of it.
    pipeline(createReadStream(target), res, () => {});
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const path = (req.url ?? '/').split(/[?#]/)[0];
    if (path === '/health') return send(res, 200, 'ok');
    if (path === '/mcp') return mcp(req, res);

    const { user, role } = userOf(req);
    if (path === '/api/me') return sendJson(res, 200, { user, role, headerTheme: o.headerTheme ?? 'app' });

    if (path === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      res.write(': connected\n\n');
      clients.add(res);
      // Proxies close quiet connections; a comment every 25 s keeps it open.
      const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }

    if (path === '/api/tokens') {
      if (req.method === 'GET') return sendJson(res, 200, { tokens: await o.tokens.list(user), days: TOKEN_DAYS });
      if (req.method === 'POST') {
        checkWrite(req);
        const body = await readJson(req);
        const days = body.days === null || body.days === undefined ? null : Number(body.days);
        try {
          return sendJson(res, 200, await o.tokens.create(user, String(body.name ?? ''), days, body.readOnly === true));
        } catch (e) {
          throw new HttpError(400, e instanceof Error ? e.message : String(e));
        }
      }
      return send(res, 405, 'Method not allowed');
    }
    if (path.startsWith('/api/tokens/') && req.method === 'DELETE') {
      checkWrite(req);
      return (await o.tokens.remove(user, decodeURIComponent(path.slice('/api/tokens/'.length)))) ? sendJson(res, 200, {}) : send(res, 404, 'no such token');
    }

    if (path.startsWith('/api/invoke/')) {
      if (req.method !== 'POST') return send(res, 405, 'Only POST');
      checkWrite(req);
      const name = path.slice('/api/invoke/'.length);
      try {
        if (name === 'doc_root_write_binary') {
          const target = decodeURIComponent(String(req.headers['x-path'] ?? ''));
          await o.storage.writeBinary(normalizeDocRootPath(target), new Uint8Array(await readBody(req)));
          return sendJson(res, 200, null);
        }
        return sendJson(res, 200, await runCommand(name, await readJson(req), context(user)));
      } catch (e) {
        if (e instanceof HttpError) throw e;
        // Command failures travel as text, like the errors of Tauri commands; those of the file system name places on the server.
        if ((e as NodeJS.ErrnoException)?.syscall) return send(res, 400, `${name}: ${(e as NodeJS.ErrnoException).code}`);
        return send(res, 400, e instanceof Error ? e.message : String(e));
      }
    }

    if (path.startsWith('/api/semantic/')) {
      if (req.method === 'POST') checkWrite(req);
      return semanticProxy(req, res, path.slice('/api/semantic'.length));
    }

    if (path.startsWith('/docroot/')) {
      const rel = decodeURIComponent(path.slice('/docroot/'.length));
      let clean: string;
      try { clean = normalizeDocRootPath(rel); } catch { return send(res, 404, 'Not found'); }
      // Only images, like the desktop's docroot: scheme: a note served as a page would run its scripts with the reader's identity.
      if (!imageTypeOfName(clean)) return send(res, 404, 'Not found');
      return serveFile(req, res, await resolveInside(docRootDir, clean).catch(() => null), IMAGE_CSP);
    }

    if (path.startsWith('/api/')) return send(res, 404, 'Not found');
    // The app: its files, and its page for everything else.
    const file = path === '/' ? null : inside(appDir, decodeURIComponent(path.slice(1)));
    return serveFile(req, res, file, APP_CSP, join(appDir, 'web.html'));
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof HttpError) return send(res, e.status, e.message);
      if (e instanceof URIError) return send(res, 400, 'malformed address');
      console.error(e);
      send(res, 500, 'internal error');
    });
  });
  server.on('close', () => {
    clearTimeout(sseTimer);
    void unwatch.then((off) => off());
    o.tools.stop();
  });
  return server;
}
