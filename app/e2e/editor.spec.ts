// Editor round-trip criteria from spike T3 (spec T2 §5), checklist button and remote-content blocking (D11).
import { expect, test, type Page } from '@playwright/test';
import type {} from './harness';

const PRESERVE = ['svg', 'style', '.card', 'details', 'notwik-unknown', 'p.head-styled', 'table', 'ul', 'img'];

test.beforeEach(async ({ page }) => {
  await page.goto('/e2e/harness.html');
  await page.waitForFunction(() => !!window.harness);
});

const load = (page: Page, body: string, path = 'n.html') =>
  page.evaluate(([b, p]) => window.harness!.note.load(b, p), [body, path] as const);
const body = (page: Page) => page.evaluate(() => window.harness!.note.getBody());

async function loadSample(page: Page): Promise<string> {
  return page.evaluate(() => {
    const h = window.harness!;
    const original = h.sanitizeBody(h.splitNote(h.sample).body);
    h.note.load(original, 'n.html');
    return original;
  });
}

test('load and save without edits is lossless and stable', async ({ page }) => {
  const original = await loadSample(page);
  const first = await body(page);
  await load(page, first);
  const second = await body(page);
  const diffs = await page.evaluate(([a, b, c]) => [window.harness!.diffHtml(a, b), window.harness!.diffHtml(b, c)], [original, first, second]);
  expect(diffs).toEqual([[], []]);
});

test('SVG and foreign HTML are preserved', async ({ page }) => {
  const original = await loadSample(page);
  const result = await page.evaluate(([a, b, selectors]) => {
    const parse = (html: string) => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
    const forms = (html: string, sel: string) =>
      Array.from(parse(html).querySelectorAll(sel), (e) => window.harness!.canonical(e.outerHTML).join('\n'));
    return (selectors as string[]).map((sel) => ({ sel, expected: forms(a as string, sel), found: forms(b as string, sel) }));
  }, [original, await body(page), PRESERVE] as const);
  for (const r of result) {
    expect(r.expected.length, r.sel).toBeGreaterThan(0);
    expect(r.found, r.sel).toEqual(r.expected);
  }
});

test('typing changes only the edited paragraph', async ({ page }) => {
  await loadSample(page);
  const before = await body(page);
  await page.evaluate(() => window.harness!.select('EDITME'));
  await page.keyboard.type('EDITED');
  const diff = await page.evaluate(([a, b]) => window.harness!.diffHtml(a, b), [before, await body(page)]);
  expect(diff.length).toBeGreaterThan(0);
  expect(diff.filter((l) => !/EDITME|EDITED/.test(l))).toEqual([]);
});

test('paste keeps formatting and removes active content', async ({ page }) => {
  await loadSample(page);
  await page.evaluate(() => window.harness!.paste(window.harness!.pasteFragment));
  const out = await body(page);
  // The canonical form normalizes color notation.
  const normalized = (await page.evaluate((o) => window.harness!.canonical(o), out)).join('\n');
  for (const good of ['Pasted report', 'rgb(192, 0, 0)', '<table']) expect(normalized).toContain(good);
  expect(out).toMatch(/<(b|strong)>bold/);
  for (const bad of ['<script', 'onclick', 'onerror', 'javascript:', '<iframe']) expect(out).not.toContain(bad);
});

test('checklist button creates items with checkboxes and removes them again', async ({ page }) => {
  await load(page, '<p>first</p>');
  await page.evaluate(() => window.harness!.select('first'));
  const button = page.getByRole('button', { name: 'Checklist' });
  await button.click();
  expect(await body(page)).toMatch(/<ul>\s*<li><input type="checkbox">\s*first<\/li>\s*<\/ul>/);

  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second');
  expect(await body(page)).toMatch(/<li><input type="checkbox">\s*second<\/li>/);

  const box = page.frameLocator('iframe').locator('input[type=checkbox]').first();
  await box.click();
  expect((await body(page)).match(/<input[^>]*\schecked/g)).toHaveLength(1);
  await box.click();
  expect(await body(page)).not.toContain('checked');

  await page.evaluate(() => window.harness!.select('second'));
  await button.click();
  expect((await body(page)).match(/<input/g)).toHaveLength(1);
});

test('remote content is not requested until allowed and the saved source is unchanged', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://remote.test/**', (route) => { requests.push(route.request().url()); return route.fulfill({ body: '' }); });
  const source = '<p>x<img src="https://remote.test/a.png" alt="a"></p>'
    + '<div style="background-image: url(\'https://remote.test/bg.png\'); height: 10px;">y</div>'
    + '<style>.r { background: url(https://remote.test/css.png); }</style><p class="r">z</p>';
  await load(page, source);
  await page.evaluate(() => window.harness!.paste('<p><img src="https://remote.test/pasted.png"></p>'));
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => window.harness!.note.blocked)).toBe(true);
  const saved = await body(page);
  expect(saved).not.toContain('notwik');
  for (const url of ['a.png', 'bg.png', 'css.png', 'pasted.png']) expect(saved).toContain(`https://remote.test/${url}`);

  await page.evaluate(() => window.harness!.note.allowRemote());
  await expect.poll(() => requests.length).toBeGreaterThanOrEqual(4);
  expect(await body(page)).toBe(saved);

  // The next note is blocked again.
  requests.length = 0;
  await load(page, '<p><img src="https://remote.test/next.png"></p>');
  await page.waitForTimeout(300);
  expect(requests).toEqual([]);
});

test('note links are inserted, followed only with Ctrl+click and never navigate', async ({ page, context }) => {
  await load(page, '<p>pick me</p>');
  await page.evaluate(() => window.harness!.select('pick'));
  const button = page.getByRole('button', { name: 'Link to note' });
  await button.click();
  expect(await body(page)).toContain('<a href="a%20b.html">pick</a> me');

  await load(page, '<p></p>');
  await button.click();
  expect(await body(page)).toContain('<a href="a%20b.html">A &lt;b&gt;</a>');

  const pages = context.pages().length;
  const url = page.url();
  const link = page.frameLocator('iframe').locator('a');
  await link.click();
  expect(await page.evaluate(() => window.harness!.followed)).toEqual([]);
  await link.click({ modifiers: ['ControlOrMeta'] });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.harness!.followed)).toEqual(['a%20b.html']);
  expect([context.pages().length, page.url()]).toEqual([pages, url]);

  await link.click();
  await page.keyboard.press('Alt+Enter');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.harness!.followed)).toEqual(['a%20b.html', 'a%20b.html']);
  expect(context.pages().length).toBe(pages);
});

test('blocked image shows a placeholder box and loads on click', async ({ page }, info) => {
  const pixel = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
  const requests: string[] = [];
  await page.route('https://remote.test/**', (route) => { requests.push(route.request().url()); return route.fulfill({ body: pixel, contentType: 'image/svg+xml' }); });
  await load(page, '<p>big</p><p><img src="https://remote.test/big.png" width="400" height="200" alt=""></p>'
    + '<p>unsized <img src="https://remote.test/unsized.png" alt=""></p><p>pixel <img src="https://remote.test/px.gif" width="1" height="1" alt=""></p>');
  const saved = await body(page);
  const images = page.frameLocator('iframe').locator('img');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('placeholder.png') });
  const boxes = await Promise.all([0, 1, 2].map(async (i) => (await images.nth(i).boundingBox())!));
  expect([boxes[0].width, boxes[0].height]).toEqual([400, 200]);
  expect(boxes[1].width).toBeGreaterThan(100);
  expect(Math.min(boxes[2].width, boxes[2].height)).toBeGreaterThanOrEqual(32);
  expect(requests).toEqual([]);

  await images.first().click();
  await expect.poll(() => requests.length).toBe(3);
  expect(await page.evaluate(() => window.harness!.note.blocked)).toBe(false);
  expect(await body(page)).toBe(saved);
  // The loaded image is no longer styled as a placeholder.
  await expect.poll(async () => (await images.nth(1).boundingBox())!.width).toBeLessThan(5);
});

test('relative images are shown through the DocRoot URL and saved unchanged', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://docroot.test/**', (route) => {
    requests.push(route.request().url());
    return route.fulfill({ body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>', contentType: 'image/svg+xml' });
  });
  const source = '<p><img src="My%20note.assets/a.png" alt=""><img src="../shared.png" alt=""></p>';
  await load(page, source, 'dir/sub/My note.html');
  await expect.poll(() => [...requests].sort()).toEqual(
    ['https://docroot.test/dir/shared.png', 'https://docroot.test/dir/sub/My%20note.assets/a.png']);
  expect(await body(page)).toBe(source);
  expect(await page.evaluate(() => window.harness!.note.blocked)).toBe(false);
  // Moving the note keeps the saved sources and resolves them from the new folder.
  requests.length = 0;
  await page.evaluate(() => window.harness!.note.relocate('other/My note.html'));
  expect(await body(page)).toBe(source);
  await expect.poll(() => requests).toContain('https://docroot.test/other/My%20note.assets/a.png');
});

for (const kind of ['paste', 'drop'] as const) {
  test(`${kind} of image files stores rasters as assets and inlines SVG`, async ({ page }) => {
    await page.route('https://docroot.test/**', (route) => route.fulfill({ body: '', contentType: 'image/png' }));
    await load(page, '<p>x</p>');
    await page.evaluate(() => window.harness!.select('x'));
    await page.evaluate((k) => window.harness!.sendFiles(k, [
      { name: 'shot.png', type: 'image/png', text: 'png' },
      { name: 'v.svg', type: 'image/svg+xml', text: '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="4"/></svg>' },
    ]), kind);
    await expect.poll(() => body(page)).toContain('<circle');
    const out = await body(page);
    expect(out).toContain('<img src="n.assets/shot.png" alt="">');
    expect(out).toContain('<svg');
    for (const bad of ['onload', '<?xml', 'blob:', 'data:', 'docroot.test']) expect(out).not.toContain(bad);
    expect(await page.evaluate(() => window.harness!.stored)).toEqual([{ name: 'shot.png', type: 'image/png', size: 3 }]);
  });
}

test('dragging an image inside the note moves it without creating an asset', async ({ page }, info) => {
  test.skip(info.project.name === 'webkit', 'Playwright WebKit closes the page on a native drag; checked in WebKitGTK by hand');
  await page.route('https://docroot.test/**', (route) => route.fulfill({
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40"/></svg>', contentType: 'image/svg+xml',
  }));
  await load(page, '<p><img src="a.png" alt=""></p><p>target paragraph</p>');
  const frame = page.frameLocator('iframe');
  await frame.locator('img').dragTo(frame.locator('p').nth(1));
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.harness!.stored)).toEqual([]);
  expect((await body(page)).match(/<img/g)).toHaveLength(1);
});

// The shapes WebKitGTK delivers instead of files (captured from a real paste and file drop).
test('pasted blob image and dropped file URI become assets', async ({ page }) => {
  await page.route('https://docroot.test/**', (route) => route.fulfill({ body: '', contentType: 'image/png' }));
  await load(page, '<p>x</p>');
  await page.evaluate(() => window.harness!.select('x'));
  await page.evaluate(() => {
    const url = URL.createObjectURL(new Blob(['abcd'], { type: 'image/png' }));
    window.harness!.paste(`<img src="${url}">`);
  });
  await expect.poll(() => body(page)).toContain('<img src="n.assets/image.png" alt="">');
  await page.evaluate(() => window.harness!.paste('<a style="color: red">file:///home/u/My%20pic.png</a>'));
  await expect.poll(() => body(page)).toContain('n.assets/My%20pic.png');
  expect(await page.evaluate(() => window.harness!.reads)).toEqual(['file:///home/u/My%20pic.png']);
  expect(await body(page)).not.toContain('file:');
});

test('text that merely mentions a file URI is pasted as text', async ({ page }) => {
  await load(page, '<p></p>');
  await page.evaluate(() => window.harness!.paste('<p>see file:///home/u/a.png here</p><p><a>file:///etc/passwd</a></p>'));
  expect(await body(page)).toContain('see file:///home/u/a.png here');
  expect(await page.evaluate(() => window.harness!.reads)).toEqual([]);
});

test('palette classes and the canvas follow the theme inside the editor', async ({ page }) => {
  await load(page, '<p class="nw-red">a</p><div class="nw-bg-green">b</div><div class="nw-warn">c</div><p class="nw-bg-green nw-red">d</p>');
  const colors = () => page.evaluate(() => {
    const doc = window.harness!.editor.getDoc();
    const style = (sel: string) => { const s = getComputedStyle(doc.querySelector(sel)!); return [s.color, s.backgroundColor]; };
    return { body: style('body'), red: style('p.nw-red'), green: style('div.nw-bg-green'), warn: style('div.nw-warn'), both: style('p.nw-bg-green') };
  });
  const light = await colors();
  expect(light.body).toEqual(['rgb(0, 0, 0)', 'rgb(255, 255, 255)']);
  expect(light.red[0]).toBe('rgb(212, 37, 37)');
  expect(light.green).toEqual(['rgb(17, 69, 30)', 'rgb(206, 243, 215)']);
  expect(light.warn[1]).toBe('rgb(253, 236, 195)');
  // An explicit text class wins over the text color of the highlight.
  expect(light.both).toEqual(['rgb(212, 37, 37)', 'rgb(206, 243, 215)']);
  await page.evaluate(() => window.harness!.applyTheme(window.harness!.darkTheme));
  const dark = await colors();
  expect(dark.body).toEqual(['rgb(215, 218, 224)', 'rgb(42, 46, 53)']);
  expect(dark.red[0]).toBe('rgb(234, 138, 138)');
  expect(dark.green[1]).toBe('rgb(24, 98, 43)');
});

test('toolbar colors write palette classes, replace each other and round-trip', async ({ page }) => {
  await load(page, '<p>plain</p><p><span style="color: #ff0000;">old</span></p>');
  const run = (cmd: 'mceApplyTextcolor' | 'mceRemoveTextcolor', format: string, value?: string) =>
    page.evaluate(([c, f, v]) => { const e = window.harness!.editor; (e as unknown as { execCommand(c: string, f: string, v?: string): void }).execCommand(c!, f!, v); }, [cmd, format, value] as const);
  await page.evaluate(() => window.harness!.select('plain'));
  await run('mceApplyTextcolor', 'forecolor', '#d42525');
  expect(await body(page)).toContain('<span class="nw-red">plain</span>');
  await run('mceApplyTextcolor', 'forecolor', '#207e37');
  expect(await body(page)).toContain('<span class="nw-green">plain</span>');
  expect(await body(page)).not.toContain('nw-red');
  await run('mceApplyTextcolor', 'hilitecolor', '#cef3d7');
  expect(await body(page)).toMatch(/<span class="nw-(green nw-bg-green|bg-green nw-green)">plain<\/span>|<span class="nw-green"><span class="nw-bg-green">plain<\/span><\/span>|<span class="nw-bg-green"><span class="nw-green">plain<\/span><\/span>/);
  // A sticker (inline hex) is replaced by the palette color.
  await page.evaluate(() => window.harness!.select('old'));
  await run('mceApplyTextcolor', 'forecolor', '#207e37');
  expect(await body(page)).toContain('<p><span class="nw-green">old</span></p>');
  // Unknown colors are ignored; removing clears the class.
  await run('mceApplyTextcolor', 'forecolor', '#123456');
  expect(await body(page)).toContain('nw-green">old');
  await run('mceRemoveTextcolor', 'forecolor');
  expect(await body(page)).toContain('<p>old</p>');
  // Saved classes survive a reload unchanged.
  const saved = await body(page);
  await load(page, saved);
  expect(await body(page)).toBe(saved);
});

test('the text color menu offers only the palette and applies a class', async ({ page }) => {
  await load(page, '<p>plain</p>');
  await page.evaluate(() => window.harness!.select('plain'));
  await page.getByRole('button', { name: /Text color/ }).last().click();
  const swatches = page.locator('.tox-swatch');
  // 18 palette colors and the 'Remove color' item; no custom color.
  await expect(swatches).toHaveCount(19);
  await page.locator('.tox-swatch[aria-label="Red"]').click();
  expect(await body(page)).toContain('<span class="nw-red">plain</span>');
});

test('pasted inline colors become palette classes and body colors are dropped', async ({ page }) => {
  await load(page, '<p>x</p>');
  await page.evaluate(() => window.harness!.select('x'));
  await page.evaluate(() => window.harness!.paste('<body style="color:#222;background:#fff"><p>a <span style="color:#ff0000">red</span> <span style="background-color:#ffff00">hi</span></p></body>'));
  const saved = await body(page);
  expect(saved).toContain('<span class="nw-red">red</span>');
  expect(saved).toContain('<span class="nw-bg-yellow">hi</span>');
  expect(saved).not.toContain('style=');
});

test('copy puts inline colors on the clipboard; text without a class stays uncolored', async ({ page }) => {
  await load(page, '<p>plain <span class="nw-red">red</span> <span class="nw-bg-green">ok</span></p>');
  const flavours = await page.evaluate(() => {
    const h = window.harness!;
    const doc = h.editor.getDoc();
    const range = doc.createRange();
    range.selectNodeContents(h.editor.getBody().firstElementChild!);
    h.editor.focus();
    h.editor.selection.setRng(range);
    const data = new DataTransfer();
    h.editor.getBody().dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
    return { html: data.getData('text/html'), types: Array.from(data.types) };
  });
  expect(flavours.html).toContain('<span style="color: #d42525;">red</span>');
  expect(flavours.html).toContain('<span style="background-color: #cef3d7; color: #11451e;">ok</span>');
  expect(flavours.html).not.toContain('nw-');
  expect(flavours.html).not.toMatch(/<p[^>]*style=/);
  // The note itself still holds classes, and pasting the copy back gives classes again.
  expect(await body(page)).toContain('class="nw-red"');
  await load(page, '<p>x</p>');
  await page.evaluate(() => window.harness!.select('x'));
  await page.evaluate((html) => window.harness!.paste(html), flavours.html);
  const pasted = await body(page);
  expect(pasted).toContain('<span class="nw-red">red</span>');
  expect(pasted).toContain('<span class="nw-bg-green">ok</span>');
});

test('dev history notes (D55) survive the editor and stay editable by the tools', async ({ page }) => {
  const result = await page.evaluate(() => {
    const d = window.harness!.devlog;
    const today = '2026-12-06';
    let tasks = d.addTask(d.devSkeleton('TASK', 'demo', today), 'Build <it> & test', ['works', 'tests pass']).body;
    tasks = d.addTask(tasks, 'Second').body;
    tasks = d.setTaskState(tasks, 'T1', '!', 'waiting');
    tasks = d.setTaskState(tasks, 'T2', 'x', undefined, 'D1');
    let progress = d.appendLog(d.devSkeleton('PROGRESS', 'demo', today), '2026-12-05', ['T1'], 'did a | pipe', 'a.ts: new; `abc1234` → D1');
    progress = d.appendLog(progress, today, ['T1', 'T2'], 'again', 'b.ts: change');
    let decisions = d.addDecision(d.devSkeleton('DECISIONS', 'demo', today), today, { title: 'Use X', context: 'c', decision: 'd', rejected: ['Y — slow', 'Z — big'], consequences: 'more', tasks: ['T1'] }).body;
    decisions = d.addDecision(decisions, today, { title: 'Tried Q', context: 'c', decision: 'd', status: 'rejected' }).body;
    decisions = d.setDecisionStatus(decisions, 'D1', 'superseded by D2');
    const out: Record<string, unknown> = {};
    for (const [kind, text] of Object.entries({ tasks, progress, decisions })) {
      window.harness!.note.load(text, 'n.html');
      const saved = window.harness!.note.getBody();
      out[kind] = { diff: window.harness!.diffHtml(text, saved), saved };
    }
    const saved = out as Record<string, { diff: unknown[]; saved: string }>;
    return {
      diffs: Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, v.diff])),
      tasks: [...d.parseTasks(saved.tasks.saved)],
      decisions: [...d.parseDecisions(saved.decisions.saved)],
      // The tools can go on with what the editor wrote.
      more: d.addTask(saved.tasks.saved, 'Third').id + d.appendLog(saved.progress.saved, today, ['T3'], 's', 'i').includes('<td>T3</td>')
        + d.addDecision(saved.decisions.saved, today, { title: 't', context: 'c', decision: 'd' }).id,
    };
  });
  expect(result.diffs).toEqual({ tasks: [], progress: [], decisions: [] });
  expect(result.tasks).toEqual([['T1', '!'], ['T2', 'x']]);
  expect(result.decisions).toEqual([['D1', 'superseded by D2'], ['D2', 'rejected']]);
  expect(result.more).toBe('T3trueD3');
});
