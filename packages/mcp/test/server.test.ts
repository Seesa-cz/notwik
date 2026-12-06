import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';

let root: string;
const bundle = join(import.meta.dirname, '..', 'dist', 'notwik-mcp.mjs');

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'notwik-mcp-srv-'));
  await writeFile(join(root, 'A.html'), '<html><head><title>Alpha</title></head><body><p>needle</p></body></html>');
  execFileSync('npm', ['run', 'build', '-w', '@notwik/mcp'], { cwd: join(import.meta.dirname, '..', '..', '..'), stdio: 'ignore' });
}, 60000);
afterAll(() => rm(root, { recursive: true, force: true }));

it('the bundled server answers tool calls over stdio', async () => {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle, root] }));
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  expect(names).toEqual(['notwik_create', 'notwik_links', 'notwik_list', 'notwik_read', 'notwik_search', 'notwik_set_properties', 'notwik_write']);
  const result = await client.callTool({ name: 'notwik_search', arguments: { query: 'needle' } });
  expect(JSON.stringify(result.content)).toContain('A.html');
  const bad = await client.callTool({ name: 'notwik_read', arguments: { path: '../x.html' } });
  expect(bad.isError).toBe(true);
  await client.close();
}, 30000);
