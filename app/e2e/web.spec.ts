// End-to-end tests of the real web version (T126, D70, T186): builds `app` in `--mode web` and `@notwik/web`, spawns the real
// Node web server over a temporary DocRoot (with a local HTTP semantic sidecar), and drives the browser behind portal headers.
import { expect, test, type BrowserContext, type FrameLocator, type Page } from '@playwright/test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fold, type SemanticNote } from '@notwik/core';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appRoot, '..');

// Valid 1×1 transparent PNG so <img> loads with naturalWidth === 1.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);

const noteHtml = (title: string, body: string, tags = '') =>
  `<!DOCTYPE html>\n<html lang="cs">\n<head>\n<meta charset="utf-8">\n<title>${title}</title>\n${tags ? `<meta name="keywords" content="${tags}">\n` : ''}</head>\n<body>\n${body}\n</body>\n</html>\n`;

async function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createNetServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as AddressInfo).port;
      srv.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

async function readJson(req: IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, any>;
}

interface FakeSidecar {
  url: string;
  token: string;
  indexed: Map<string, SemanticNote>;
  searchCalls: number;
  close(): Promise<void>;
}

async function startFakeSidecar(token = 'web-sem-secret'): Promise<FakeSidecar> {
  const indexed = new Map<string, SemanticNote>();
  let searchCalls = 0;

  const server: Server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    const url = req.url ?? '/';
    if (url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ready: true }));
      return;
    }
    if (url === '/v1/sync' && req.method === 'POST') {
      const body = await readJson(req);
      const stamps: { path: string; stamp: string }[] = body.notes ?? [];
      const keep = new Set(stamps.map((s) => s.path));
      let removed = 0;
      for (const existing of [...indexed.keys()]) {
        if (!keep.has(existing)) { indexed.delete(existing); removed++; }
      }
      const stale = stamps.filter((s) => indexed.get(s.path)?.stamp !== s.stamp).map((s) => s.path);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ stale, removed }));
      return;
    }
    if (url === '/v1/upsert' && req.method === 'POST') {
      const body = await readJson(req);
      for (const n of (body.notes ?? []) as SemanticNote[]) indexed.set(n.path, n);
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
      return;
    }
    if (url === '/v1/remove' && req.method === 'POST') {
      const body = await readJson(req);
      for (const p of (body.paths ?? []) as string[]) indexed.delete(p);
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
      return;
    }
    if (url === '/v1/search' && req.method === 'POST') {
      searchCalls++;
      const body = await readJson(req);
      const q = fold(String(body.query ?? ''));
      const wantedTags: string[] = (body.tags ?? []).map((t: string) => fold(t));
      const tagMode: 'or' | 'and' = body.tag_mode === 'and' ? 'and' : 'or';
      const folderPrefix = body.folder ? `${String(body.folder).replace(/\/+$/, '')}/` : '';

      const hits = [...indexed.values()]
        .filter((n) => !folderPrefix || n.path.startsWith(folderPrefix))
        .filter((n) => {
          if (!wantedTags.length) return true;
          const noteTags = new Set(n.tags.map((t) => fold(t)));
          return tagMode === 'and' ? wantedTags.every((t) => noteTags.has(t)) : wantedTags.some((t) => noteTags.has(t));
        })
        .map((n) => {
          const text = n.chunks.map((c) => c.text).join(' ');
          const folded = fold(`${n.title} ${text}`);
          // Simulate semantic similarity: "tropicka sklizen" matches notes about apples or bananas even without literal word overlap.
          const semanticFruit = q.includes('tropicka') && (folded.includes('apples') || folded.includes('bananas'));
          const literal = q.split(/\s+/).filter(Boolean).some((w) => folded.includes(w));
          if (!semanticFruit && !literal) return null;
          const first = n.chunks[0] ?? { heading: '', text: '' };
          return {
            path: n.path,
            title: n.title,
            tags: n.tags,
            heading: first.heading,
            snippet: first.text.slice(0, 140),
            score: folded.includes('bananas') ? 0.94 : 0.88,
          };
        })
        .filter((h): h is NonNullable<typeof h> => h !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, Number(body.k ?? 20));

      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ hits }));
      return;
    }
    res.writeHead(404).end('not found');
  });

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    token,
    indexed,
    get searchCalls() { return searchCalls; },
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}

let buildDir = '';
let serverBundle = '';
let tmpDir = '';
let docRootDir = '';
let dataDir = '';
let sidecar: FakeSidecar;
let webProc: ChildProcess | null = null;
let webBase = '';

// Chromium and WebKit run this file in parallel workers, next to the Vite dev server of the other tests: each worker
// builds into its own output and skips Vite's one-build-per-project lock.
test.beforeAll(async ({}, { workerIndex }) => {
  buildDir = await mkdtemp(join(tmpdir(), 'notwik-web-dist-'));
  execFileSync('npx', ['vite', 'build', '--mode', 'web', '--outDir', buildDir, '--bypass-lock'], { cwd: appRoot, stdio: 'pipe' });
  // The bundle stays in packages/web/dist so that its external `jsdom` still resolves; the last --outfile wins.
  serverBundle = join(repoRoot, 'packages', 'web', 'dist', `notwik-web-e2e-${workerIndex}.mjs`);
  execFileSync('npm', ['run', 'build', '-w', '@notwik/web', '--', `--outfile=${serverBundle}`], { cwd: repoRoot, stdio: 'pipe' });
});

test.afterAll(async () => {
  if (buildDir) await rm(buildDir, { recursive: true, force: true });
  if (serverBundle) await rm(serverBundle, { force: true });
});

async function startWeb(port: number): Promise<void> {
  webProc = spawn(process.execPath, [serverBundle], {
    cwd: repoRoot,
    env: {
      ...process.env,
      NOTWIK_DOCROOT: docRootDir,
      NOTWIK_DATA: dataDir,
      NOTWIK_APP_DIR: buildDir,
      NOTWIK_HOST: '127.0.0.1',
      NOTWIK_PORT: String(port),
      NOTWIK_HEADER_THEME: 'custom',
      NOTWIK_SEMANTIC_URL: sidecar.url,
      NOTWIK_SEMANTIC_TOKEN: sidecar.token,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Wait until the real HTTP server answers /health.
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${webBase}/health`);
      if (r.ok) break;
    } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function stopWeb(): Promise<void> {
  webProc!.kill('SIGTERM');
  await new Promise((resolveExit) => webProc!.once('exit', resolveExit));
  webProc = null;
}

test.beforeEach(async () => {
  pageErrors = [];
  tmpDir = await mkdtemp(join(tmpdir(), 'notwik-web-e2e-'));
  docRootDir = join(tmpDir, 'docroot');
  dataDir = join(tmpDir, 'data');
  await mkdir(join(docRootDir, 'Alpha.assets'), { recursive: true });
  await mkdir(join(docRootDir, 'Projekty'), { recursive: true });
  await mkdir(join(docRootDir, 'Archiv'), { recursive: true });

  await writeFile(
    join(docRootDir, 'Alpha.html'),
    noteHtml('Alpha', '<p>First note about apples.</p>\n<p><img src="Alpha.assets/pic.png" alt="apple"></p>', 'fruit'),
  );
  await writeFile(join(docRootDir, 'Alpha.assets', 'pic.png'), PNG_1X1);
  await writeFile(join(docRootDir, 'Projekty', 'Beta.html'), noteHtml('Beta', '<p>Second note about bananas.</p>', 'fruit, yellow'));
  await writeFile(join(docRootDir, 'Projekty', 'Gamma.html'), noteHtml('Gamma', '<p>Third note.</p>'));
  await writeFile(join(docRootDir, 'Archiv', '.notwik.yaml'), 'description: Archived notes\nsemantic_search: false\n');
  await writeFile(join(docRootDir, 'Archiv', 'Secret.html'), noteHtml('Secret', '<p>Archived bananas and apples.</p>', 'fruit'));

  sidecar = await startFakeSidecar();
  const port = await freePort();
  webBase = `http://127.0.0.1:${port}`;
  await startWeb(port);
});

test.afterEach(async () => {
  if (webProc) await stopWeb();
  await sidecar.close();
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
  expect(pageErrors).toEqual([]);
});

let pageErrors: string[] = [];

async function openAsPortalUser(browserContext: BrowserContext, user = 'pavel', groups = 'class-admin'): Promise<Page> {
  await browserContext.setExtraHTTPHeaders({ 'remote-user': user, 'remote-groups': groups });
  const page = await browserContext.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  return page;
}

const treeItem = (page: Page, name: string) => page.getByRole('tree').getByRole('button', { name: new RegExp(`^([▸▾] )?${name}$`) });
const editorFrame = (page: Page): FrameLocator => page.locator('.editor:not(.hidden) iframe').first().contentFrame();

test('web: a note saved by somebody else causes no request for unchanged category settings', async ({ context }) => {
  const page = await openAsPortalUser(context);
  const reads: string[] = [];
  page.on('request', (req) => { if (req.url().endsWith('/api/invoke/doc_root_read')) reads.push((JSON.parse(req.postData() ?? '{}') as { path: string }).path); });
  await page.goto(webBase);
  await expect(treeItem(page, 'Alpha')).toBeVisible();
  await expect.poll(() => reads).toContain('Archiv/.notwik.yaml');
  reads.length = 0;
  await writeFile(join(docRootDir, 'New.html'), noteHtml('New', '<p>n</p>'));
  await expect(treeItem(page, 'New')).toBeVisible();
  await expect.poll(() => reads).toContain('New.html');
  expect(reads.filter((p) => p.endsWith('.notwik.yaml'))).toEqual([]);
});

test('web: changes made while the server was away appear once it is back', async ({ context }) => {
  const page = await openAsPortalUser(context);
  await page.goto(webBase);
  await expect(treeItem(page, 'Alpha')).toBeVisible();
  const stopping = Date.now();
  await stopWeb();
  // It ends by itself although the browser still listens for changes.
  expect(Date.now() - stopping).toBeLessThan(5000);
  await writeFile(join(docRootDir, 'Missed.html'), noteHtml('Missed', '<p>m</p>'));
  await startWeb(Number(new URL(webBase).port));
  await expect(treeItem(page, 'Missed')).toBeVisible({ timeout: 20_000 });
});

test('web: the content security policy allows the app and stops event handlers in the editor frame', async ({ context }) => {
  const page = await openAsPortalUser(context);
  const violations: string[] = [];
  page.on('console', (m) => { if (/content.security.policy/i.test(m.text())) violations.push(m.text()); });
  await page.goto(webBase);
  await treeItem(page, 'Alpha').click();
  const image = editorFrame(page).locator('img[alt="apple"]');
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  expect(violations).toEqual([]);

  // A handler that got past the sanitizer does not run.
  await editorFrame(page).locator('body').evaluate((b) => { b.insertAdjacentHTML('beforeend', '<img src="/docroot/none.png" onerror="parent.hacked = true">'); });
  await expect.poll(() => violations.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as unknown as { hacked?: boolean }).hacked)).toBeUndefined();
});

test('web: portal header, C2 unified server index (0 note reads on cold start, 0 index_save) and MCP access tokens', async ({ context }) => {
  // Without portal headers, /api/me is rejected with 401.
  expect((await fetch(`${webBase}/api/me`)).status).toBe(401);

  const page = await openAsPortalUser(context, 'pavel', 'class-admin');
  const invoked: string[] = [];
  const readPaths: string[] = [];
  page.on('request', (req) => {
    const m = req.url().match(/\/api\/invoke\/([^/?]+)/);
    if (!m) return;
    const cmd = decodeURIComponent(m[1]);
    invoked.push(cmd);
    if (cmd === 'doc_root_read') {
      try {
        const parsed = JSON.parse(req.postData() ?? '{}') as { path?: string };
        if (parsed.path) readPaths.push(parsed.path);
      } catch { /* ignore */ }
    }
  });

  await page.goto(webBase);
  await expect(page.locator('header.web-header.custom')).toBeVisible();
  await expect(page.getByRole('button', { name: 'pavel ▾' })).toHaveAttribute('title', 'Role: class-admin');
  await expect(treeItem(page, 'Alpha')).toBeVisible();

  // Desktop-only Choose DocRoot is hidden in the web hamburger menu.
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  expect(await page.getByRole('menuitem').allTextContents()).toEqual(['Koš', 'Nastavení', 'O aplikaci…']);
  await page.keyboard.press('Escape');

  // C2: cold load received the server's NoteIndex via index_load, so 0 note files (.html/.md) were read over HTTP!
  expect(invoked).toContain('index_load');
  expect(readPaths.filter((p) => /\.(html?|md)$/i.test(p))).toEqual([]);

  // Open Alpha, verify the DocRoot image loads, edit and save with Ctrl+S; client never calls index_save.
  await treeItem(page, 'Alpha').click();
  const body = editorFrame(page).locator('body');
  await expect(body).toContainText('First note about apples.');
  await expect.poll(() => body.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1);

  await body.locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Saved from web.');
  await expect(page.locator('.doc-header')).toContainText('neuloženo');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.locator('.doc-header')).toContainText('uloženo');
  await expect.poll(() => readFile(join(docRootDir, 'Alpha.html'), 'utf8')).toContain('Saved from web.');
  await page.waitForTimeout(250);
  expect(invoked.filter((c) => c === 'index_save')).toHaveLength(0);

  // Rebuilding the index from Settings uses index_rebuild on the server without per-note browser downloads.
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Nastavení' }).click();
  const settings = page.getByRole('dialog', { name: 'Nastavení' });
  await expect(settings).toBeVisible();
  // Desktop-only sections (MCP server, Updates, Locations) are absent on the web.
  await expect(settings.getByRole('button', { name: 'Server MCP' })).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Aktualizace' })).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Umístění' })).toHaveCount(0);
  const rebuilt = page.waitForResponse((r) => r.url().includes('/api/invoke/index_rebuild'));
  await settings.getByRole('button', { name: 'Znovu sestavit index' }).click();
  await expect(settings).toHaveCount(0);
  await expect.poll(() => invoked.filter((c) => c === 'index_rebuild').length).toBe(1);
  await rebuilt;
  // The open tab may be re-read; no other note is downloaded.
  expect(readPaths.filter((p) => /\.(html?|md)$/i.test(p) && p !== 'Alpha.html')).toEqual([]);

  // Create an MCP access token in WebHeader, call POST /mcp with it, then revoke it.
  await page.getByRole('button', { name: 'pavel ▾' }).click();
  await page.getByRole('menuitem', { name: 'Vytvořit přístupový token…' }).click();
  const tokDlg = page.getByRole('dialog', { name: 'Vytvořit přístupový token…' });
  await tokDlg.getByRole('textbox', { name: 'Název' }).fill('e2e-cli');
  await tokDlg.getByRole('checkbox', { name: /^Jen čtení/ }).check();
  await tokDlg.getByRole('button', { name: 'Vytvořit' }).click();
  const token = (await tokDlg.getByTestId('new-token').textContent())?.trim() ?? '';
  expect(token).toMatch(/^nwk_/);
  await tokDlg.getByRole('button', { name: 'Zavřít' }).click();

  const mcpCall = (bearer: string) => fetch(`${webBase}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${bearer}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'notwik_list', arguments: {} } }),
  });
  const mcpOk = await mcpCall(token);
  expect(mcpOk.status).toBe(200);
  expect(await mcpOk.text()).toContain('Alpha.html');

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'pavel ▾' }).click();
  await expect(page.locator('.token')).toContainText('jen čtení');
  await expect(page.locator('.token')).toContainText(/použit \d/);
  await page.getByRole('button', { name: 'Smazat token e2e-cli' }).click();
  await expect(page.getByText('Žádné tokeny')).toBeVisible();
  expect((await mcpCall(token)).status).toBe(401);
});

test('web: Trash dialog shows web deletions with author and web hint, restores notes with assets and empties permanently', async ({ context }) => {
  const page = await openAsPortalUser(context, 'pavel');
  await page.goto(webBase);
  await expect(treeItem(page, 'Alpha')).toBeVisible();

  // Select Alpha and delete it via the toolbar button.
  await treeItem(page, 'Alpha').click();
  await page.getByRole('toolbar', { name: 'Akce se soubory' }).getByRole('button', { name: 'Smazat' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Smazat' }).click();
  await expect(treeItem(page, 'Alpha')).toHaveCount(0);
  await expect(stat(join(docRootDir, 'Alpha.html'))).rejects.toThrow();

  // Open Trash dialog from the hamburger menu.
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Koš' }).click();
  const trashDlg = page.getByRole('dialog', { name: 'Koš' });
  await expect(trashDlg).toBeVisible();
  await expect(trashDlg).toContainText('Koš pro vše smazané v notwiku, v prohlížeči i přes MCP. Smazání odtud je trvalé.');
  const alphaRow = trashDlg.locator('label.item', { hasText: 'Alpha.html' });
  await expect(alphaRow).toHaveAttribute('title', 'Smazal(a): pavel');

  // Restore Alpha (+ Alpha.assets/pic.png).
  await alphaRow.getByRole('checkbox').click();
  await trashDlg.getByRole('button', { name: 'Obnovit vybrané (1)' }).click();
  await expect(trashDlg.getByTestId('trash-message')).toContainText('Obnoveno: Alpha.html');
  await expect(trashDlg.getByTestId('trash-summary')).toHaveText('Koš je prázdný.');
  await trashDlg.getByRole('button', { name: 'Zavřít' }).click();

  await expect(treeItem(page, 'Alpha')).toBeVisible();
  await expect(stat(join(docRootDir, 'Alpha.assets', 'pic.png'))).resolves.toBeTruthy();

  // Delete Projekty/Gamma, then empty the trash permanently.
  await treeItem(page, 'Projekty').click();
  await treeItem(page, 'Gamma').click();
  await page.getByRole('toolbar', { name: 'Akce se soubory' }).getByRole('button', { name: 'Smazat' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Smazat' }).click();
  await expect(treeItem(page, 'Gamma')).toHaveCount(0);

  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Koš' }).click();
  await expect(trashDlg.locator('label.item', { hasText: 'Projekty/Gamma.html' })).toBeVisible();
  await trashDlg.getByRole('button', { name: 'Vysypat koš' }).click();
  await trashDlg.getByRole('button', { name: 'Trvale smazat' }).click();
  await expect(trashDlg.getByTestId('trash-summary')).toHaveText('Koš je prázdný.');
  expect(await readdir(join(docRootDir, '.notwik-trash')).catch(() => [])).toEqual([]);
});

test('web: semantic search "Podle významu" works in the GUI, respects excluded categories and filters tags by OR/AND', async ({ context }) => {
  // Wait for NotwikTools on the server to push non-excluded notes to the semantic sidecar (Archiv/Secret.html stays excluded).
  await expect.poll(() => [...sidecar.indexed.keys()].sort()).toEqual(['Alpha.html', 'Projekty/Beta.html', 'Projekty/Gamma.html']);

  const page = await openAsPortalUser(context, 'pavel');
  await page.goto(webBase);
  await expect(treeItem(page, 'Alpha')).toBeVisible();

  // Verify Settings → Semantic search shows Ready without desktop executable/install controls, and lists Archiv as excluded.
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Nastavení' }).click();
  const settings = page.getByRole('dialog', { name: 'Nastavení' });
  await expect(settings).toContainText('Připraveno');
  await expect(settings.getByText('Nainstalovat sémantické hledání…')).toHaveCount(0);
  await expect(settings.locator('fieldset[data-section="semantic"]')).toContainText('Archiv');
  await settings.getByRole('button', { name: 'Zrušit' }).click();

  // Turn on "Podle významu" and search for a semantic-only query (zero literal word overlap).
  await page.getByRole('checkbox', { name: 'Podle významu' }).check();
  await page.getByRole('searchbox').fill('tropická sklizeň');
  const results = page.locator('.results');
  await expect(results).toContainText('Beta');
  await expect(results).toContainText('Alpha');
  await expect(results).not.toContainText('Secret');
  expect(sidecar.searchCalls).toBeGreaterThan(0);

  // Combine semantic search with OR vs AND tag filtering.
  await page.getByRole('button', { name: 'Štítky' }).click();
  const tagDlg = page.getByRole('dialog');
  await tagDlg.getByRole('checkbox', { name: /^fruit/ }).check();
  await tagDlg.getByRole('checkbox', { name: /^yellow/ }).check();
  await tagDlg.getByRole('button', { name: 'Použít' }).click();

  await expect(results).toContainText('Alpha');
  await expect(results).toContainText('Beta');
  await page.getByRole('button', { name: 'Režim shody štítků' }).click();
  await expect(results).not.toContainText('Alpha');
  await expect(results).toContainText('Beta');
});

test('web: concurrent edit by another user pushes via SSE and resolves through T127 content diff', async ({ context, browserName }) => {
  const page = await openAsPortalUser(context, 'pavel');
  await page.goto(webBase);
  await treeItem(page, 'Alpha').click();

  const body = editorFrame(page).locator('body');
  await expect(body).toContainText('First note about apples.');
  await body.getByText('apples').dblclick();
  // WebKit's Desktop Safari profile claims to be a Mac, so the editor expects Meta there.
  await page.keyboard.press(browserName === 'webkit' ? 'Meta+b' : 'Control+b');
  await page.keyboard.press('End');
  await page.keyboard.type(' Pavel unsaved note.');
  await expect(page.locator('.doc-header')).toContainText('neuloženo');

  // Another user saves a conflicting edit to Alpha.html through the web API; SSE pushes doc-root-change.
  const externalHtml = noteHtml('Alpha', '<p>First note about oranges.</p>\n<p><img src="Alpha.assets/pic.png" alt="apple"></p>', 'fruit');
  const res = await fetch(`${webBase}/api/invoke/doc_root_write`, {
    method: 'POST',
    headers: { 'remote-user': 'anna', 'remote-groups': 'class-admin', 'x-requested-with': 'notwik', 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'Alpha.html', content: externalHtml }),
  });
  expect(res.status).toBe(200);

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Soubor byl změněn mimo aplikaci');
  await alert.getByRole('button', { name: 'Porovnat změny…' }).click();

  const cmp = page.getByRole('dialog', { name: 'Porovnání verzí — Alpha' });
  await expect(cmp).toBeVisible();
  await expect(cmp.getByTestId('diff-disk').first()).toContainText('oranges.');
  await expect(cmp.getByTestId('diff-local').first()).toContainText('Pavel unsaved note.');
  await expect(cmp).toContainText('Změna formátování: tučné');

  await cmp.getByRole('button', { name: 'Uložit jako kopii' }).click();
  await expect(cmp).toHaveCount(0);
  await expect(alert).toHaveCount(0);
  const rootFiles = await readdir(docRootDir);
  const copyFile = rootFiles.find((f) => f.startsWith('Alpha (konflikt ') && f.endsWith('.html'));
  expect(copyFile).toBeTruthy();
  expect(await readFile(join(docRootDir, copyFile!), 'utf8')).toContain('Pavel unsaved note.');
  expect(await readFile(join(docRootDir, 'Alpha.html'), 'utf8')).toContain('oranges.');
});
