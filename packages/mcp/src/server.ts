// Headless notwik MCP server: the notwik_* tools over a DocRoot folder, no GUI needed (D44, D49).
// Usage: node notwik-mcp.mjs [--http] <DocRoot>   (or NOTWIK_DOCROOT=<DocRoot>; NOTWIK_WRITE_DIR limits the writes to a folder; NOTWIK_USAGE_LOG=<file> writes the usage log; NOTWIK_MCP_TOKEN_FILE=<file> = HTTP clients must send the token in it); --http = daemon on 127.0.0.1:$NOTWIK_MCP_PORT (7732), default = stdio
import { readFileSync } from 'node:fs';
import { HttpSemanticIndex, NullSemanticIndex } from '@notwik/core';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_PORT, startHttp } from './http';
import { NodeStorage } from './node-storage';
import { buildServer } from './register';
import { NotwikTools } from './tools';
import { UsageLog } from './usage-log';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? process.env.NOTWIK_DOCROOT;
if (!root) {
  console.error('Usage: notwik-mcp [--http] <DocRoot>  (or set NOTWIK_DOCROOT)');
  process.exit(2);
}

// Semantic search is on when a token is given (NOTWIK_SEMANTIC_TOKEN or NOTWIK_SEMANTIC_TOKEN_FILE); the service URL defaults to the sidecar's.
const tokenFile = process.env.NOTWIK_SEMANTIC_TOKEN_FILE;
const semanticToken = process.env.NOTWIK_SEMANTIC_TOKEN ?? (tokenFile ? readFileSync(tokenFile, 'utf8').trim() : '');
const semantic = semanticToken ? new HttpSemanticIndex(process.env.NOTWIK_SEMANTIC_URL ?? 'http://127.0.0.1:7731', semanticToken) : new NullSemanticIndex();
// Reading covers the whole DocRoot; writes only go below NOTWIK_WRITE_DIR (default '.' = everywhere).
const tools = new NotwikTools(new NodeStorage(root), semantic, { writeDir: process.env.NOTWIK_WRITE_DIR });
const usage = process.env.NOTWIK_USAGE_LOG ? new UsageLog(process.env.NOTWIK_USAGE_LOG) : undefined;
// No top-level await: the same source also builds the CommonJS bundle of the single executable (build-sea.mjs).
async function main() {
  await tools.start();
  if (process.argv.includes('--http')) {
    const port = Number(process.env.NOTWIK_MCP_PORT ?? DEFAULT_PORT);
    const accessFile = process.env.NOTWIK_MCP_TOKEN_FILE;
    const access = accessFile ? readFileSync(accessFile, 'utf8').trim() : undefined;
    if (access === '') throw new Error(`${accessFile}: the access token is empty`);
    await startHttp(tools, port, usage, access);
    console.error(`notwik MCP on http://127.0.0.1:${port}/mcp  (DocRoot ${root})`);
  } else {
    await buildServer(tools, { log: usage }).connect(new StdioServerTransport());
    // The watcher would keep the process alive after the client has gone.
    process.stdin.on('close', () => process.exit(0));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
