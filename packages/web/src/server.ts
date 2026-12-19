// notwik web server (T126, D70): the app in the browser and MCP over one shared DocRoot, behind netdock-portal.
// Environment: NOTWIK_DOCROOT (required), NOTWIK_DATA (settings, tokens, themes, cache; default ./notwik-data), NOTWIK_APP_DIR (web build;
// default ../../app/dist-web next to this file), NOTWIK_PORT (8080), NOTWIK_HOST (0.0.0.0), NOTWIK_SEMANTIC_URL + NOTWIK_SEMANTIC_TOKEN or
// NOTWIK_SEMANTIC_TOKEN_FILE (semantic search; the token file may appear later, the sidecar writes it on its first start),
// NOTWIK_HEADER_THEME (app = header in the app theme, custom = header in the netdock-portal colours; default app),
// NOTWIK_DEV_USER (user for requests without Remote-User; development only).
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpSemanticIndex, NullSemanticIndex } from '@notwik/core';
import { NodeStorage } from '@notwik/mcp/node-storage';
import { NotwikTools } from '@notwik/mcp/tools';
import { UsageLog } from '@notwik/mcp/usage-log';
import { createWebServer, HEADER_THEMES, type HeaderTheme } from './app';
import { fileIndexCache } from './commands';
import { TokenStore } from './tokens';
import { UserSettingsStore } from './user-settings';

const env = process.env;
const docRoot = env.NOTWIK_DOCROOT;
if (!docRoot) {
  console.error('NOTWIK_DOCROOT is required');
  process.exit(2);
}
const data = resolve(env.NOTWIK_DATA ?? 'notwik-data');
const headerTheme = (env.NOTWIK_HEADER_THEME || 'app') as HeaderTheme;
if (!HEADER_THEMES.includes(headerTheme)) {
  console.error(`NOTWIK_HEADER_THEME must be one of ${HEADER_THEMES.join(', ')}`);
  process.exit(2);
}
const appDir = resolve(env.NOTWIK_APP_DIR ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'app', 'dist-web'));

/** The sidecar writes its token file on its first start, which may come after ours: read it until present, then cache it. */
let cachedSemanticToken = '';
function semanticToken(): string {
  if (env.NOTWIK_SEMANTIC_TOKEN) return env.NOTWIK_SEMANTIC_TOKEN;
  if (cachedSemanticToken) return cachedSemanticToken;
  const file = env.NOTWIK_SEMANTIC_TOKEN_FILE;
  if (file && existsSync(file)) cachedSemanticToken = readFileSync(file, 'utf8').trim();
  return cachedSemanticToken;
}

async function main() {
  await mkdir(docRoot!, { recursive: true });
  await mkdir(data, { recursive: true });
  const url = env.NOTWIK_SEMANTIC_URL;
  const semantic = url ? { url: url.replace(/\/+$/, ''), get token() { return semanticToken(); } } : null;
  const indexFile = join(data, 'cache', 'index.json');
  const storage = new NodeStorage(docRoot!);
  const tools = new NotwikTools(
    storage,
    semantic ? new LazySemanticIndex(semantic.url) : new NullSemanticIndex(),
    { indexCache: fileIndexCache(indexFile) },
  );
  await tools.start();
  const server = createWebServer({
    storage, docRootDir: docRoot!, tools, appDir, semantic, devUser: env.NOTWIK_DEV_USER, headerTheme,
    tokens: new TokenStore(join(data, 'tokens.json')),
    settings: new UserSettingsStore(join(data, 'users')),
    themesDir: join(data, 'themes'),
    indexFile,
    usageLog: new UsageLog(join(data, 'logs', 'mcp-usage.jsonl')),
  });
  const port = Number(env.NOTWIK_PORT ?? 8080);
  server.listen(port, env.NOTWIK_HOST ?? '0.0.0.0', () => console.error(`notwik web on port ${port}  DocRoot ${resolve(docRoot!)}  data ${data}`));
  // As the first process of a container the server gets no default handling of these signals: `docker stop` would wait and kill it.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      server.close(() => process.exit(0));
      // Requests under way get a moment; the event streams of browsers would never end.
      setTimeout(() => server.closeAllConnections(), 1500);
    });
  }
}

/** HttpSemanticIndex whose token is read on every call, so a sidecar that starts later is picked up. */
class LazySemanticIndex extends HttpSemanticIndex {
  constructor(url: string) {
    super(url, '', (target, init) => fetch(target, { ...init, headers: { ...init.headers, Authorization: `Bearer ${semanticToken()}` } }));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
