import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { get, type Server } from 'node:http';
import { NodeStorage } from '@notwik/mcp/node-storage';
import { NoteIndex } from '@notwik/core';
import { NotwikTools } from '@notwik/mcp/tools';
import { createWebServer } from '../src/app';
import { fileIndexCache } from '../src/commands';
import { TokenStore } from '../src/tokens';
import { UserSettingsStore, userFileName } from '../src/user-settings';

let dir: string;
let server: Server;
let base: string;
let tokens: TokenStore;

const NOTE = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Alpha</title></head><body><p>apples</p></body></html>';
const asUser = (user: string, init: RequestInit = {}) => ({ ...init, headers: { 'remote-user': user, 'remote-groups': 'class-admin', 'x-requested-with': 'notwik', ...(init.headers ?? {}) } });
const invoke = (user: string, cmd: string, args: unknown = {}) =>
  fetch(`${base}/api/invoke/${cmd}`, asUser(user, { method: 'POST', body: JSON.stringify(args), headers: { 'content-type': 'application/json' } }));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'notwik-web-'));
  const root = join(dir, 'docroot');
  await mkdir(join(root, 'a.assets'), { recursive: true });
  await writeFile(join(root, 'a.html'), NOTE);
  await writeFile(join(root, 'a.assets', 'p.png'), Buffer.from([137, 80, 78, 71]));
  await mkdir(join(dir, 'app', 'assets'), { recursive: true });
  await writeFile(join(dir, 'app', 'web.html'), '<html>app</html>');
  const storage = new NodeStorage(root);
  tokens = new TokenStore(join(dir, 'data', 'tokens.json'));
  server = createWebServer({
    storage, docRootDir: root, tools: new NotwikTools(storage), tokens, appDir: join(dir, 'app'), semantic: null,
    settings: new UserSettingsStore(join(dir, 'data', 'users')), themesDir: join(dir, 'data', 'themes'), indexFile: join(dir, 'data', 'cache', 'index.json'),
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await rm(dir, { recursive: true, force: true });
});

describe('web server', () => {
  it('needs the portal identity except on /health and /mcp', async () => {
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/me`)).status).toBe(401);
    expect(await (await fetch(`${base}/api/me`, asUser('pavel'))).json()).toEqual({ user: 'pavel', role: 'class-admin', headerTheme: 'app' });
    expect((await fetch(`${base}/mcp`, { method: 'POST' })).status).toBe(401);
  });

  it('serves the app, falls back to its page and never leaves its folder', async () => {
    expect(await (await fetch(`${base}/`, asUser('u'))).text()).toBe('<html>app</html>');
    expect(await (await fetch(`${base}/some/route`, asUser('u'))).text()).toBe('<html>app</html>');
    expect(await (await fetch(`${base}/docroot/a.assets/p.png`, asUser('u'))).arrayBuffer()).toHaveProperty('byteLength', 4);
    expect((await fetch(`${base}/docroot/..%2Fdata%2Ftokens.json`, asUser('u'))).status).toBe(404);
  });

  it('serves only images of the DocRoot, so that no document runs scripts on the origin of the app', async () => {
    const root = join(dir, 'docroot');
    await writeFile(join(root, 'evil.html'), '<script>fetch("/api/tokens")</script>');
    await mkdir(join(root, 'assets'));
    await writeFile(join(root, 'assets', 'evil.svg'), '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
    for (const name of ['evil.html', 'a.html', '.notwik.yaml', 'a.assets']) expect((await fetch(`${base}/docroot/${name}`, asUser('u'))).status).toBe(404);
    const svg = await fetch(`${base}/docroot/assets/evil.svg`, asUser('u'));
    expect(svg.headers.get('content-type')).toBe('image/svg+xml');
    expect(svg.headers.get('content-security-policy')).toMatch(/default-src 'none'.*sandbox/);
    if (process.platform !== 'win32') {
      await writeFile(join(dir, 'outside.png'), 'x');
      await symlink(join(dir, 'outside.png'), join(root, 'link.png'));
      expect((await fetch(`${base}/docroot/link.png`, asUser('u'))).status).toBe(404);
    }
    // Only the hashed files of the app build never change.
    expect(svg.headers.get('cache-control')).toBe('no-cache');
  });

  it('sends the app with a content security policy', async () => {
    const csp = (await fetch(`${base}/`, asUser('u'))).headers.get('content-security-policy');
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it.runIf(process.platform === 'linux')('closes the file when the client aborts a download', async () => {
    const file = join(dir, 'docroot', 'big.png');
    await writeFile(file, Buffer.alloc(20 * 1024 * 1024));
    const open = async () => (await Promise.all((await readdir('/proc/self/fd')).map((fd) => readlink(`/proc/self/fd/${fd}`).catch(() => '')))).filter((t) => t === file).length;
    for (let i = 0; i < 5; i++) {
      await new Promise<void>((done, fail) => {
        const req = get(`${base}/docroot/big.png`, { headers: { 'remote-user': 'u' } }, (res) => res.once('data', () => { req.destroy(); done(); }));
        req.on('error', fail);
      });
    }
    await expect.poll(open, { timeout: 5000 }).toBe(0);
  });

  it('runs the app commands over the shared DocRoot with per-user settings', async () => {
    expect(await (await invoke('u', 'doc_root_read', { path: 'a.html' })).text()).toContain('apples');
    expect((await invoke('u', 'doc_root_write', { path: 'b.html', content: NOTE })).status).toBe(200);
    expect(await readFile(join(dir, 'docroot', 'b.html'), 'utf8')).toBe(NOTE);
    expect((await invoke('u', 'doc_root_read', { path: '../x' })).status).toBe(400);
    expect((await invoke('u', 'no_such_command')).status).toBe(400);
    // Settings belong to their user; the author defaults to the user name.
    await invoke('anna', 'settings_set_language', { language: 'en' });
    expect(await (await invoke('anna', 'settings_language')).json()).toBe('en');
    expect(await (await invoke('petr', 'settings_language')).json()).toBe('cs');
    expect(await (await invoke('petr', 'settings_autosave')).json()).toEqual({ enabled: false, seconds: 2 });
    expect(await (await invoke('petr', 'settings_author')).json()).toBe('petr');
    expect(JSON.parse(await readFile(join(dir, 'data', 'users', userFileName('anna')), 'utf8'))).toEqual({ language: 'en' });
  });

  it('errors name neither the folders of the server nor its internals; a malformed address is a bad request', async () => {
    for (const [cmd, args] of [['doc_root_read', { path: 'x/none.html' }], ['doc_root_mkdir', { path: 'a.html/x' }], ['doc_root_copy', { from: 'none', to: 'b' }], ['doc_root_remove', { path: '.notwik-trash/none' }], ['theme_read', { name: 'none' }]] as const) {
      const r = await invoke('u', cmd, args);
      expect(r.status, cmd).toBe(400);
      expect(await r.text(), cmd).not.toContain(dir);
    }
    expect(await (await invoke('u', 'doc_root_read', { path: 'x/none.html' })).text()).toBe('x/none.html: not found');
    for (const bad of ['/%zz', '/docroot/%zz.png']) expect((await fetch(base + bad, asUser('u'))).status).toBe(400);
    expect((await fetch(`${base}//`, asUser('u'))).status).toBe(200);
  });

  it('a write over a newer version is refused and changes nothing', async () => {
    const read = async () => readFile(join(dir, 'docroot', 'a.html'), 'utf8');
    expect((await invoke('u', 'doc_root_write', { path: 'a.html', content: 'mine', expected: 'old' })).status).toBe(400);
    expect(await read()).toBe(NOTE);
    expect((await invoke('u', 'doc_root_write', { path: 'a.html', content: 'mine', expected: NOTE })).status).toBe(200);
    expect(await read()).toBe('mine');
  });

  it('moves a removed note with its assets into one trash item; removing from the trash erases', async () => {
    expect((await invoke('u', 'doc_root_remove', { path: 'a.html' })).status).toBe(200);
    // The app removes the assets folder after the note: it is in the trash already.
    expect((await invoke('u', 'doc_root_remove', { path: 'a.assets' })).status).toBe(200);
    const listing = (await (await invoke('u', 'doc_root_list')).json()) as { path: string }[];
    const paths = listing.map((e) => e.path);
    expect(paths.filter((p) => !p.startsWith('.notwik-trash'))).toEqual([]);
    const stamp = paths.find((p) => /^\.notwik-trash\/[^/]+$/.test(p))!;
    expect(paths).toEqual(expect.arrayContaining([`${stamp}/a.html`, `${stamp}/a.assets/p.png`, `${stamp}/.notwik-deleted.json`]));
    expect(JSON.parse(await (await invoke('u', 'doc_root_read', { path: `${stamp}/.notwik-deleted.json` })).json() as string)).toMatchObject({ path: 'a.html', by: 'u' });
    expect((await invoke('u', 'doc_root_remove', { path: stamp })).status).toBe(200);
    expect(((await (await invoke('u', 'doc_root_list')).json()) as unknown[]).length).toBe(1);
  });

  it('refuses changes without the request header (cross-site forms)', async () => {
    const r = await fetch(`${base}/api/invoke/doc_root_write`, { method: 'POST', body: 'path=x', headers: { 'remote-user': 'u', 'content-type': 'application/x-www-form-urlencoded' } });
    expect(r.status).toBe(403);
  });

  it('creates, lists and deletes tokens of the signed-in user; MCP accepts only valid ones', async () => {
    const created = (await (await fetch(`${base}/api/tokens`, asUser('pavel', { method: 'POST', body: JSON.stringify({ name: 'laptop', days: 30 }), headers: { 'content-type': 'application/json' } }))).json()) as { id: string; token: string; expires: string };
    expect(created.token).toMatch(/^nwk_/);
    expect(Date.parse(created.expires) - Date.now()).toBeGreaterThan(29 * 86_400_000);
    const list = (await (await fetch(`${base}/api/tokens`, asUser('pavel'))).json()) as { tokens: { name: string; token?: string }[] };
    expect(list.tokens.map((t) => t.name)).toEqual(['laptop']);
    expect(list.tokens[0].token).toBeUndefined();
    expect(((await (await fetch(`${base}/api/tokens`, asUser('anna'))).json()) as { tokens: unknown[] }).tokens).toEqual([]);
    expect(await readFile(join(dir, 'data', 'tokens.json'), 'utf8')).not.toContain(created.token);

    const call = (token: string) => fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }),
    });
    expect((await call(created.token)).status).toBe(200);
    expect((await call('nwk_wrong')).status).toBe(401);
    // Somebody else cannot delete it; its owner can, and then it stops working.
    expect((await fetch(`${base}/api/tokens/${created.id}`, asUser('anna', { method: 'DELETE' }))).status).toBe(404);
    expect((await fetch(`${base}/api/tokens/${created.id}`, asUser('pavel', { method: 'DELETE' }))).status).toBe(200);
    expect((await call(created.token)).status).toBe(401);
  });

  it('a read-only token gets only the reading tools; older tokens keep full access; the last use is noted', async () => {
    const file = join(dir, 'data', 'tokens.json');
    const make = async (body: object) => ((await (await fetch(`${base}/api/tokens`, asUser('u', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))).json()) as { token: string }).token;
    const [reader, writer] = [await make({ name: 'r', days: null, readOnly: true }), await make({ name: 'w', days: 30 })];
    const call = async (token: string, method: string, params: object = {}) => (await fetch(`${base}/mcp`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })).text();
    const names = async (token: string) => (JSON.parse(await call(token, 'tools/list')) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name).sort();
    expect(await names(reader)).toEqual(['categories', 'links', 'list', 'read', 'search', 'status', 'tags'].map((n) => `notwik_${n}`));
    expect(await names(writer)).toEqual(expect.arrayContaining(['notwik_read', 'notwik_write', 'notwik_reindex', 'notwik_set_category']));
    expect(await call(reader, 'tools/call', { name: 'notwik_read', arguments: { path: 'a.html' } })).toContain('apples');
    expect(await call(reader, 'tools/call', { name: 'notwik_write', arguments: { path: 'a.html', body: '<p>x</p>' } })).toMatch(/not found/i);
    expect(await readFile(join(dir, 'docroot', 'a.html'), 'utf8')).toBe(NOTE);
    const list = async () => ((await (await fetch(`${base}/api/tokens`, asUser('u'))).json()) as { tokens: { name: string; readOnly?: boolean; lastUsed?: string; hash?: string; user?: string }[] }).tokens;
    expect((await list()).map((t) => [t.name, t.readOnly === true, typeof t.lastUsed, t.hash, t.user])).toEqual([['r', true, 'string', undefined, undefined], ['w', false, 'string', undefined, undefined]]);
    await expect.poll(async () => (await readFile(file, 'utf8')).match(/lastUsed/g)?.length).toBe(2);
  });

  it('pushes DocRoot changes as server-sent events', async () => {
    const controller = new AbortController();
    const r = await fetch(`${base}/api/events`, { ...asUser('u'), signal: controller.signal });
    const reader = r.body!.getReader();
    await reader.read();
    await writeFile(join(dir, 'docroot', 'c.html'), NOTE);
    let text = '';
    while (!text.includes('doc-root-change')) text += new TextDecoder().decode((await reader.read()).value);
    controller.abort();
    expect(text).toContain('event: doc-root-change');
  });

  it('serves the server NoteIndex read-only via index_load, persists it on disk and rebuilds via index_rebuild', async () => {
    const raw = (await (await invoke('u', 'index_load')).json()) as string;
    const browserIndex = new NoteIndex();
    browserIndex.restore(raw);
    const entries = await new NodeStorage(join(dir, 'docroot')).list();
    expect(browserIndex.notes).toEqual([{ path: 'a.html', title: 'Alpha' }]);
    // Stamps match the server listing, so a cold browser open reads zero individual note files.
    expect(browserIndex.staleCount(entries)).toBe(0);
    // The server wrote index.json itself; client index_save is a harmless no-op that cannot corrupt it.
    const indexPath = join(dir, 'data', 'cache', 'index.json');
    expect(await readFile(indexPath, 'utf8')).toBe(raw);
    expect((await invoke('u', 'index_save', { data: 'corrupted' })).status).toBe(200);
    expect(await readFile(indexPath, 'utf8')).toBe(raw);

    // A restarted NotwikTools instance restores index.json without re-reading unchanged note files.
    const storage2 = new NodeStorage(join(dir, 'docroot'));
    let reads = 0;
    const origRead = storage2.readText.bind(storage2);
    storage2.readText = (p) => { reads++; return origRead(p); };
    const tools2 = new NotwikTools(storage2, undefined, { indexCache: fileIndexCache(indexPath) });
    expect(await tools2.list()).toEqual([{ path: 'a.html', title: 'Alpha', tags: [] }]);
    expect(reads).toBe(0);

    // index_rebuild drops the cache, re-reads from disk and returns the fresh snapshot.
    await writeFile(join(dir, 'docroot', 'b.html'), NOTE.replace('Alpha', 'Beta'));
    const rebuilt = (await (await invoke('u', 'index_rebuild')).json()) as string;
    const afterRebuild = new NoteIndex();
    afterRebuild.restore(rebuilt);
    expect(afterRebuild.notes.map((n) => n.title).sort()).toEqual(['Alpha', 'Beta']);
  });
});

it('the first changes after a restart may come at once', async () => {
  const file = join(dir, 'data', 't.json');
  await new TokenStore(file).create('u', 'old', 30);
  const restarted = new TokenStore(file);
  await Promise.all(['a', 'b', 'c'].map((name) => restarted.create('u', name, 30)));
  expect((await new TokenStore(file).list('u')).map((t) => t.name)).toEqual(['old', 'a', 'b', 'c']);
  const users = new UserSettingsStore(join(dir, 'data', 'users'));
  await Promise.all([users.update('u', (s) => { s.author = 'x'; }), users.update('u', (s) => { s.language = 'en'; })]);
  expect(await new UserSettingsStore(join(dir, 'data', 'users')).get('u')).toEqual({ author: 'x', language: 'en' });
});

describe('TokenStore', () => {
  it('rejects expired tokens and duplicate names', async () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const store = new TokenStore(join(dir, 'data', 't.json'), () => now);
    const t = await store.create('u', 'a', 30);
    expect(await store.verify(t.token)).toEqual({ user: 'u', readOnly: false });
    await expect(store.create('u', 'A', null)).rejects.toThrow('exists already');
    await expect(store.create('u', 'b', 7)).rejects.toThrow('validity');
    now = new Date('2026-02-01T00:00:00Z');
    expect(await store.verify(t.token)).toBeNull();
    const forever = await store.create('u', 'b', null);
    expect(forever.expires).toBeNull();
    expect(await new TokenStore(join(dir, 'data', 't.json'), () => now).verify(forever.token)).toEqual({ user: 'u', readOnly: false });
  });
});
