import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

let root: string;
const bundle = join(import.meta.dirname, '..', 'dist', 'notwik-mcp.mjs');

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'notwik-mcp-srv-'));
  await writeFile(join(root, '.notwik.yaml'), 'description: Test root category.\n');
  await writeFile(join(root, 'A.html'), '<html><head><title>Alpha</title></head><body><p>needle</p></body></html>');
  execFileSync('npm', ['run', 'build', '-w', '@notwik/mcp'], { cwd: join(import.meta.dirname, '..', '..', '..'), stdio: 'ignore' });
}, 60000);
afterAll(() => rm(root, { recursive: true, force: true }));

it('the bundled server answers tool calls over stdio', async () => {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle, root] }));
  const tools = (await client.listTools()).tools;
  const names = tools.map((t) => t.name).sort();
  expect(names).toEqual(['notwik_categories', 'notwik_create', 'notwik_delete', 'notwik_dev_decision', 'notwik_dev_log', 'notwik_dev_task', 'notwik_links', 'notwik_list', 'notwik_move', 'notwik_patch', 'notwik_read', 'notwik_reindex', 'notwik_search', 'notwik_set_category', 'notwik_set_properties', 'notwik_status', 'notwik_tags', 'notwik_write']);
  expect(client.getInstructions()).toContain('notwik_*');
  expect(client.getInstructions()).not.toContain('.notwik.yaml');
  expect(client.getInstructions()).not.toContain('DocRoot');
  expect(tools.find((t) => t.name === 'notwik_read')?.annotations?.readOnlyHint).toBe(true);
  expect(tools.find((t) => t.name === 'notwik_write')?.annotations?.destructiveHint).toBe(true);
  const result = await client.callTool({ name: 'notwik_search', arguments: { query: 'needle' } });
  expect(JSON.stringify(result.content)).toContain('A.html');
  const bad = await client.callTool({ name: 'notwik_read', arguments: { path: '../x.html' } });
  expect(bad.isError).toBe(true);
  await client.close();
}, 30000);

it('the HTTP daemon answers tool calls and refuses foreign hosts', async () => {
  const port = 17000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, [bundle, '--http', root], { env: { ...process.env, NOTWIK_MCP_PORT: String(port) }, stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    await new Promise<void>((resolve, reject) => {
      child.stderr.on('data', (d) => /notwik MCP on/.test(String(d)) && resolve());
      child.once('exit', () => reject(new Error('daemon exited')));
    });
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    const result = await client.callTool({ name: 'notwik_search', arguments: { query: 'needle' } });
    expect(JSON.stringify(result.content)).toContain('A.html');
    await client.close();
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    const foreign = await new Promise<number>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: '/health', headers: { host: 'evil.example' } }, (res) => resolve(res.statusCode ?? 0));
      req.once('error', reject).end();
    });
    expect(foreign).toBe(403);
  } finally {
    child.kill();
  }
}, 30000);

it('the daemon writes the usage log of its calls with the client and without note bodies', async () => {
  const port = 19000 + Math.floor(Math.random() * 900);
  const logFile = join(root, '..', `usage-${port}.jsonl`);
  const child = spawn(process.execPath, [bundle, '--http', root], { env: { ...process.env, NOTWIK_MCP_PORT: String(port), NOTWIK_USAGE_LOG: logFile }, stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    await new Promise<void>((resolve, reject) => {
      child.stderr.on('data', (d) => /notwik MCP on/.test(String(d)) && resolve());
      child.once('exit', () => reject(new Error('daemon exited')));
    });
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: { 'user-agent': 'usage-test/1' } } }));
    await client.callTool({ name: 'notwik_search', arguments: { query: 'needle' } });
    await client.callTool({ name: 'notwik_create', arguments: { title: 'Logged', body: `<p>${'w'.repeat(400)}</p>` } });
    await client.callTool({ name: 'notwik_read', arguments: { path: '../x.html' } });
    await client.close();
    const lines = (await readFile(logFile, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
    const search = lines.find((l) => l.tool === 'notwik_search');
    expect(search).toMatchObject({ client: 'usage-test/1', args: { query: 'needle' }, results_n: 1 });
    expect(search.top[0].path).toBe('A.html');
    expect(lines.find((l) => l.tool === 'notwik_create').args).toMatchObject({ title: 'Logged', body_chars: 407 });
    expect(JSON.stringify(lines)).not.toContain('wwwwwwwwww');
    expect(lines.find((l) => l.tool === 'notwik_read').error).toBeTruthy();
  } finally {
    child.kill();
    await rm(logFile, { force: true });
  }
}, 30000);

it('the stdio server exits when the client goes away', async () => {
  const child = spawn(process.execPath, [bundle, root], { stdio: ['pipe', 'ignore', 'ignore'] });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  await new Promise((r) => setTimeout(r, 500));
  child.stdin.end();
  await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error('still running')), 5000))]);
}, 15000);

it('the HTTP daemon with a token file refuses clients without the token and does not start with an empty one', async () => {
  const port = 19100 + Math.floor(Math.random() * 800);
  const file = join(root, '..', `${basename(root)}-token`);
  const run = () => spawn(process.execPath, [bundle, '--http', root], { env: { ...process.env, NOTWIK_MCP_PORT: String(port), NOTWIK_MCP_TOKEN_FILE: file }, stdio: ['ignore', 'ignore', 'pipe'] });
  await writeFile(file, '\n');
  try {
    expect(await new Promise((resolve) => run().once('exit', resolve))).toBe(1);
    await writeFile(file, 'secret\n');
    const child = run();
    try {
      await new Promise<void>((resolve, reject) => {
        child.stderr.on('data', (d) => /notwik MCP on/.test(String(d)) && resolve());
        child.once('exit', () => reject(new Error('daemon exited')));
      });
      const list = (headers: Record<string, string>) => fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      for (const headers of [{}, { authorization: 'Bearer wrong' }, { authorization: 'secret' }]) expect((await list(headers as Record<string, string>)).status).toBe(401);
      const ok = await list({ authorization: 'Bearer secret' });
      expect(ok.status).toBe(200);
      expect(await ok.text()).toContain('notwik_read');
      expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    } finally {
      child.kill();
    }
  } finally {
    await rm(file, { force: true });
  }
});
