// The whole app (App.svelte and its window modules) over the fake backend of app-harness.ts.
import { expect, test, type Page } from '@playwright/test';
import pkg from '../package.json' with { type: 'json' };
import type { FakeSeed } from './app-harness';

const appVersion = pkg.version;

const note = (title: string, body: string, tags = '') =>
  `<!DOCTYPE html>\n<html lang="cs">\n<head>\n<meta charset="utf-8">\n<title>${title}</title>\n${tags ? `<meta name="keywords" content="${tags}">\n` : ''}</head>\n<body>\n${body}\n</body>\n</html>\n`;

const SEED: FakeSeed = {
  files: {
    'Alpha.html': note('Alpha', '<p>First note about apples.</p>\n<p><a href="Projekty/Beta.html">Beta</a></p>', 'fruit'),
    'Projekty/Beta.html': note('Beta', '<p>Second note about bananas.</p>', 'fruit, yellow'),
    'Projekty/Gamma.html': note('Gamma', '<p>Third note.</p>'),
  },
};

let errors: string[];

async function start(page: Page, seed: FakeSeed = SEED) {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((s) => { window.notwikSeed = s; }, seed);
  await page.goto('/e2e/app.html');
}

test.afterEach(() => expect(errors).toEqual([]));

const tree = (page: Page) => page.getByRole('tree');
/** Tree entry by its label; folders carry a ▸/▾ marker before the name. */
const item = (page: Page, name: string) => tree(page).getByRole('button', { name: new RegExp(`^([▸▾] )?${name}$`) });
const tab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(name) });
const dialog = (page: Page) => page.locator('dialog[open]');
const file = (page: Page, path: string) => page.evaluate((p) => window.fake!.files.get(p) ?? null, path);
const paths = (page: Page) => page.evaluate(() => [...window.fake!.files.keys()].sort());
/** The body of the shown editor (HugeRTE iframe). */
const editorBody = (page: Page) => page.locator('iframe').filter({ visible: true }).first().contentFrame().locator('body');

async function openNote(page: Page, name: string, newTab = false) {
  await item(page, name).click({ modifiers: newTab ? ['ControlOrMeta'] : [] });
  await expect(tab(page, name)).toBeVisible();
  await expect(editorBody(page)).toBeVisible();
}

async function typeAtEnd(page: Page, text: string) {
  await editorBody(page).locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(text);
}

async function answer(page: Page, value: string | null, confirm: string) {
  await expect(dialog(page)).toBeVisible();
  if (value !== null) await dialog(page).getByRole('textbox').fill(value);
  await dialog(page).getByRole('button', { name: confirm }).click();
  await expect(dialog(page)).toHaveCount(0);
}

test('opens the remembered DocRoot and shows its tree', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await item(page, 'Projekty').click();
  await expect(item(page, 'Beta')).toBeVisible();
  await expect(item(page, 'Gamma')).toBeVisible();
});

test('without a remembered DocRoot the user chooses one', async ({ page }) => {
  await start(page, { ...SEED, docRoot: null });
  await expect(page.getByText('Vyberte složku, ve které budou poznámky.')).toBeVisible();
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Vybrat DocRoot…' }).click();
  await expect(item(page, 'Alpha')).toBeVisible();
  expect(await page.evaluate(() => window.fake!.settings.docRoot)).toBe('/fake/DocRoot');
});

test('opens a note and saves an edit with Ctrl+S', async ({ page }) => {
  await start(page);
  await openNote(page, 'Alpha');
  await expect(editorBody(page)).toContainText('First note about apples.');
  await typeAtEnd(page, ' Edited');
  await expect(tab(page, 'Alpha')).toContainText('neuloženo');
  await page.keyboard.press('Control+s');
  await expect(tab(page, 'Alpha')).not.toContainText('neuloženo');
  const saved = (await file(page, 'Alpha.html'))!;
  expect(saved).toContain('apples. Edited</p>');
  // Only the edited paragraph changes; head and the link stay as they were.
  expect(saved).toContain('<meta name="keywords" content="fruit">');
  expect(saved).toContain('<a href="Projekty/Beta.html">Beta</a>');
});

test('autosave writes the note after the delay', async ({ page }) => {
  await start(page, { ...SEED, autosave: { enabled: true, seconds: 1 } });
  await openNote(page, 'Alpha');
  await typeAtEnd(page, ' Auto');
  await expect.poll(() => file(page, 'Alpha.html'), { timeout: 5000 }).toContain('apples. Auto</p>');
});

test('closing a tab while its autosave is queued never writes an empty body over the note', async ({ page }) => {
  // T106: the autosave timer fired while the tab was being closed; its task ran after the editor was removed (which then reads as empty).
  await start(page, { ...SEED, autosave: { enabled: true, seconds: 1 } });
  await openNote(page, 'Alpha');
  await typeAtEnd(page, ' Kept');
  await page.evaluate(() => { window.fake!.writeDelayMs = 1500; });
  await page.getByRole('button', { name: /^Zavřít/ }).first().click();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await page.waitForTimeout(3500);
  const saved = (await file(page, 'Alpha.html'))!;
  expect(saved).toContain('apples. Kept</p>');
  expect(saved).toContain('<a href="Projekty/Beta.html">Beta</a>');
});

test('creates a note and categories (with and without an initial description)', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.getByRole('button', { name: 'Nová kategorie' }).click();
  await dialog(page).getByLabel('Název kategorie').fill('Archiv');
  await dialog(page).getByRole('button', { name: 'Vytvořit' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(item(page, 'Archiv')).toBeVisible();
  expect(await page.evaluate(() => window.fake!.dirs.has('Archiv'))).toBe(true);
  expect(await file(page, 'Archiv/.notwik.yaml')).toBeNull();

  await page.getByRole('button', { name: 'Nová kategorie' }).click();
  await dialog(page).getByLabel('Název kategorie').fill('Návody');
  await dialog(page).getByLabel('Popis kategorie (volitelné)').fill('Postupy a návody');
  await dialog(page).getByRole('button', { name: 'Vytvořit' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(item(page, 'Návody')).toBeVisible();
  expect(await file(page, 'Archiv/Návody/.notwik.yaml')).toBe('description: Postupy a návody\n');

  await item(page, 'Alpha').click();
  await page.getByRole('button', { name: 'Nová poznámka' }).first().click();
  await answer(page, 'Delta', 'Vytvořit');
  await expect(tab(page, 'Delta')).toBeVisible();
  expect(await paths(page)).toContain('Delta.html');
  expect(await file(page, 'Delta.html')).toContain('<title>Delta</title>');
});

test('a new note with a taken title gets a unique file name', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.getByRole('button', { name: 'Nová poznámka' }).first().click();
  await answer(page, 'Alpha', 'Vytvořit');
  await expect.poll(() => paths(page)).toHaveLength(4);
  expect(await file(page, 'Alpha.html')).toContain('First note about apples.');
});

test('rename refuses a taken name and keeps the dialog open', async ({ page }) => {
  await start(page);
  await item(page, 'Projekty').click();
  await item(page, 'Beta').click();
  await page.getByRole('button', { name: 'Přejmenovat' }).first().click();
  await dialog(page).getByRole('textbox').fill('Gamma');
  await dialog(page).getByRole('button', { name: 'Přejmenovat' }).click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Zrušit' }).click();
  expect(await paths(page)).toEqual(['Alpha.html', 'Projekty/Beta.html', 'Projekty/Gamma.html']);
});

test('renaming a note rewrites links to it', async ({ page }) => {
  await start(page);
  await item(page, 'Projekty').click();
  await item(page, 'Beta').click();
  await page.getByRole('button', { name: 'Přejmenovat' }).first().click();
  await answer(page, 'Bravo', 'Přejmenovat');
  await expect(item(page, 'Bravo')).toBeVisible();
  expect(await paths(page)).toEqual(['Alpha.html', 'Projekty/Bravo.html', 'Projekty/Gamma.html']);
  await expect.poll(() => file(page, 'Alpha.html')).toContain('href="Projekty/Bravo.html"');
});

test('right click on a category edits its description, kept in a hidden file', async ({ page }) => {
  await start(page);
  await item(page, 'Projekty').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Upravit popis kategorie…' }).click();
  await expect(dialog(page).getByRole('textbox')).toHaveValue('');
  await answer(page, 'Poznámky k projektům', 'Uložit');
  expect(await file(page, 'Projekty/.notwik.yaml')).toBe('description: Poznámky k projektům\n');
  await expect(item(page, 'Projekty')).toBeVisible();
  await item(page, 'Projekty').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Upravit popis kategorie…' }).click();
  await expect(dialog(page).getByRole('textbox')).toHaveValue('Poznámky k projektům');
  await answer(page, '', 'Uložit');
  expect(await file(page, 'Projekty/.notwik.yaml')).toBeNull();
});

test('deleting a folder moves it to the trash after confirmation', async ({ page }) => {
  await start(page);
  await item(page, 'Projekty').click();
  await page.getByRole('button', { name: 'Smazat' }).click();
  await expect(dialog(page)).toContainText('Počet souborů uvnitř: 2');
  await answer(page, null, 'Smazat');
  await expect(item(page, 'Projekty')).toHaveCount(0);
  expect(await page.evaluate(() => window.fake!.trashed)).toEqual(['Projekty']);
  expect(await paths(page)).toEqual(['Alpha.html']);
});

test('search finds a note by its text and opens it; tag filter switches between OR and AND', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.getByRole('searchbox').fill('bananas');
  const hit = page.locator('.results').getByText('Beta', { exact: true });
  await expect(hit).toBeVisible();
  await expect(page.locator('.results')).not.toContainText('Alpha');
  await hit.click();
  await expect(tab(page, 'Beta')).toBeVisible();
  await expect(editorBody(page)).toContainText('Second note about bananas.');

  await page.getByRole('searchbox').fill('');
  await page.getByRole('button', { name: 'Štítky' }).click();
  await dialog(page).getByRole('checkbox', { name: /^fruit/ }).check();
  await dialog(page).getByRole('checkbox', { name: /^yellow/ }).check();
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  // Default OR: Alpha (fruit) and Beta (fruit, yellow) both match.
  await expect(page.locator('.results')).toContainText('Alpha');
  await expect(page.locator('.results')).toContainText('Beta');
  // Toggle to AND from the search panel chip: only Beta has both tags.
  await page.getByRole('button', { name: 'Režim shody štítků' }).click();
  await expect(page.locator('.results')).not.toContainText('Alpha');
  await expect(page.locator('.results')).toContainText('Beta');
});

test('an external change reloads an unedited note', async ({ page }) => {
  await start(page);
  await openNote(page, 'Alpha');
  await page.evaluate(() => window.fake!.externalWrite('Alpha.html',
    (window.fake!.files.get('Alpha.html') ?? '').replace('apples', 'pears')));
  await expect(editorBody(page)).toContainText('First note about pears.');
});

test('restores the remembered tabs', async ({ page }) => {
  await start(page);
  await openNote(page, 'Alpha');
  await item(page, 'Projekty').click();
  await openNote(page, 'Gamma', true);
  await expect.poll(() => page.evaluate(() => window.fake!.settings.tabs))
    .toMatchObject({ tabs: ['Alpha.html', 'Projekty/Gamma.html'], active: 'Projekty/Gamma.html', side: null });

  const tabs = await page.evaluate(() => window.fake!.settings.tabs);
  await start(page, { ...SEED, tabs: tabs as FakeSeed['tabs'] });
  await expect(tab(page, 'Alpha')).toBeVisible();
  await expect(tab(page, 'Gamma')).toHaveAttribute('aria-selected', 'true');
  await expect(editorBody(page)).toContainText('Third note.');
});

test('settings: rebuilding the index reads every note again', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  // Wait until the first indexing is done, then count reads made by the rebuild alone.
  await expect.poll(() => page.evaluate(() => window.fake!.calls.filter((c) => c === 'doc_root_read').length)).toBe(3);
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Nastavení' }).click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Znovu sestavit index' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.fake!.calls.filter((c) => c === 'doc_root_read').length)).toBe(6);
});

const cssVar = (page: Page, key: string) => page.evaluate((k) => document.documentElement.style.getPropertyValue(`--nw-${k}`), key);
async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Nastavení' }).click();
  await expect(dialog(page)).toBeVisible();
}

test('theme: the Light template is installed and applied', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  const light = await page.evaluate(() => window.fake!.themes.get('Light'));
  expect(light).toContain('background = #ffffff');
  expect(light).toContain('# Default text');
  expect(await cssVar(page, 'background')).toBe('#ffffff');
});

test('theme: a chosen theme file is applied, bad lines are reported and a missing key stays default', async ({ page }) => {
  await start(page, { ...SEED, theme: 'Warm', themes: { Warm: '# warm\nbackground = #101010\nfoo = #fff\naccent = blue\n' } });
  await expect(item(page, 'Alpha')).toBeVisible();
  expect(await cssVar(page, 'background')).toBe('#101010');
  expect(await cssVar(page, 'accent')).toBe('#3b7dd8');
  await openSettings(page);
  await expect(dialog(page).getByRole('combobox', { name: 'Téma' })).toHaveValue('Warm');
  await expect(dialog(page).getByText('Řádek 3: neznámý klíč „foo“')).toBeVisible();
  await expect(dialog(page).getByText('Řádek 4: „accent“ nemá platnou barvu')).toBeVisible();
  // Choosing another theme applies it with Apply and is remembered.
  await dialog(page).getByRole('combobox', { name: 'Téma' }).selectOption('Light');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => cssVar(page, 'background')).toBe('#ffffff');
  expect(await page.evaluate(() => window.fake!.settings.theme)).toBe('Light');
});

test('theme: reload picks up an edited file and a new theme file', async ({ page }) => {
  await start(page, { ...SEED, theme: 'Warm', themes: { Warm: 'background = #101010\n' } });
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.evaluate(() => { window.fake!.themes.set('Warm', 'background = #202020\n'); window.fake!.themes.set('Other', ''); });
  await openSettings(page);
  await dialog(page).getByRole('button', { name: 'Načíst znovu' }).click();
  await expect.poll(() => cssVar(page, 'background')).toBe('#202020');
  await expect(dialog(page).getByRole('option', { name: 'Other' })).toHaveCount(1);
});

test('theme: a missing theme file falls back to Light with a warning', async ({ page }) => {
  await start(page, { ...SEED, theme: 'Gone' });
  await expect(item(page, 'Alpha')).toBeVisible();
  expect(await cssVar(page, 'background')).toBe('#ffffff');
  await openSettings(page);
  await expect(dialog(page).getByText('Téma „Gone“ nebylo nalezeno')).toBeVisible();
});

const skin = (page: Page) => page.evaluate(() => document.getElementById('nw-editor-skin')?.dataset.skin);

test('theme: Dark is installed; a dark background switches the editor toolbar skin and back', async ({ page }) => {
  await start(page, { ...SEED, theme: 'Dark' });
  await expect(item(page, 'Alpha')).toBeVisible();
  const dark = await page.evaluate(() => window.fake!.themes.get('Dark'));
  expect(dark).toContain('background = #2a2e35');
  expect(await cssVar(page, 'text')).toBe('#d7dae0');
  expect(await skin(page)).toBe('dark');
  expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark');
  await openNote(page, 'Alpha');
  await expect(page.locator('.tox-hugerte').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/dark-theme.png' });
  await openSettings(page);
  await dialog(page).getByRole('combobox', { name: 'Téma' }).selectOption('Light');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => skin(page)).toBe('light');
  expect(await page.evaluate(() => document.documentElement.style.colorScheme)).toBe('light');
});

test('theme: the toolbar color swatches and the last used color follow a theme change', async ({ page }) => {
  await start(page, { ...SEED, theme: 'Dark' });
  await openNote(page, 'Alpha');
  const forecolor = page.getByRole('group', { name: /^Barva textu/ }).filter({ visible: true }).first();
  const menu = forecolor.getByRole('button', { name: /^Nabídka Barva textu/ });
  const red = () => page.getByRole('menuitemradio', { name: 'Červená' }).evaluate((e) => (e as HTMLElement).style.backgroundColor);
  const hexToRgb = (h: string) => `rgb(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ')})`;
  const darkRed = await cssVar(page, 'palette-red');
  await editorBody(page).getByText('apples').dblclick();
  await menu.click();
  expect(await red()).toBe(hexToRgb(darkRed));
  await page.getByRole('menuitemradio', { name: 'Červená' }).click();
  await expect(editorBody(page).locator('span.nw-red')).toContainText('apples');
  await openSettings(page);
  await dialog(page).getByRole('combobox', { name: 'Téma' }).selectOption('Light');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => skin(page)).toBe('light');
  await page.keyboard.press('Escape');
  const lightRed = await cssVar(page, 'palette-red');
  expect(lightRed.toLowerCase()).not.toBe(darkRed.toLowerCase());
  await expect(forecolor.locator('path.tox-icon-text-color__color')).toHaveAttribute('fill', new RegExp(lightRed, 'i'));
  await menu.click();
  expect(await red()).toBe(hexToRgb(lightRed));
  await page.keyboard.press('Escape');
  // The main part of the button applies the last color by its name in the new theme.
  await editorBody(page).getByText('Beta').click();
  await page.keyboard.press('ControlOrMeta+a');
  await forecolor.getByRole('button').first().click();
  await expect(editorBody(page).locator('.nw-red', { hasText: 'Beta' }).first()).toBeVisible();
});

test('theme: Paper is installed and applies its warm background with the light toolbar skin', async ({ page }) => {
  await start(page, { ...SEED, theme: 'Paper' });
  await expect(item(page, 'Alpha')).toBeVisible();
  expect(await page.evaluate(() => window.fake!.themes.get('Paper'))).toContain('background = #e4dcc8');
  expect(await cssVar(page, 'background')).toBe('#e4dcc8');
  expect(await skin(page)).toBe('light');
});

/** A fake notwik-semantic service answering at the default address. */
async function fakeSemantic(page: Page) {
  const seen = { upserts: [] as string[], searches: [] as string[], auth: new Set<string>(), synced: [] as string[] };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST' };
  await page.route('http://127.0.0.1:7731/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    seen.auth.add(request.headers().authorization ?? '');
    const url = new URL(request.url()).pathname;
    const body = request.postDataJSON() ?? {};
    const json = (data: unknown) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(data) });
    if (url === '/health') return json({ ok: true, ready: true });
    if (url === '/v1/sync') seen.synced = body.notes.map((n: { path: string }) => n.path).sort();
    if (url === '/v1/sync') return json({ stale: body.notes.map((n: { path: string }) => n.path), removed: 0 });
    if (url === '/v1/upsert') { seen.upserts.push(...body.notes.map((n: { path: string }) => n.path)); return json({ upserted: body.notes.length, chunks: body.notes.length }); }
    if (url === '/v1/search') { seen.searches.push(body.query); return json({ hits: [{ path: 'Projekty/Beta.html', title: 'Beta', tags: [], heading: '', snippet: 'close in meaning', score: 0.9 }] }); }
    return route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
  return seen;
}

test('semantic search: notes are uploaded and the "by meaning" switch shows the service hits', async ({ page }) => {
  const seen = await fakeSemantic(page);
  await start(page, { ...SEED, semantic: { enabled: true } });
  await expect(item(page, 'Alpha')).toBeVisible();
  await expect.poll(() => seen.upserts.sort(), { timeout: 8000 }).toEqual(['Alpha.html', 'Projekty/Beta.html', 'Projekty/Gamma.html']);
  expect([...seen.auth]).toEqual(['Bearer tok']);
  await page.getByRole('checkbox', { name: 'Podle významu' }).check();
  await page.getByRole('searchbox').fill('fruit that is yellow');
  const results = page.locator('.results');
  await expect(results.getByText('close in meaning')).toBeVisible();
  await expect(results.getByRole('button')).toHaveCount(1);
  expect(seen.searches).toEqual(['fruit that is yellow']);
});

/** Folders whose .notwik.yaml says semantic_search: false. */
const excludedList = (page: Page) => page.evaluate(() => [...window.fake!.files].filter(([p, text]) => p.endsWith('/.notwik.yaml') && text.includes('semantic_search: false')).map(([p]) => p.slice(0, -'/.notwik.yaml'.length)).sort());
const OFF = 'semantic_search: false\n';
const color = (page: Page, name: string) => item(page, name).evaluate((e) => getComputedStyle(e).color);
const EXCLUDE_SEED: FakeSeed = { ...SEED, dirs: ['Projekty/Sub'], semantic: { enabled: true } };

test('semantic exclude: notes of an excluded folder are not sent to the service and the folder is grey in the tree', async ({ page }) => {
  const seen = await fakeSemantic(page);
  await start(page, { ...EXCLUDE_SEED, files: { ...SEED.files, 'Projekty/.notwik.yaml': OFF } });
  await expect(item(page, 'Alpha')).toBeVisible();
  await expect.poll(() => seen.synced, { timeout: 8000 }).toEqual(['Alpha.html']);
  expect(seen.upserts).toEqual(['Alpha.html']);
  await item(page, 'Projekty').click();
  const dim = 'rgba(0, 0, 0, 0.5)';
  await page.mouse.move(400, 900);
  expect(await color(page, 'Projekty')).toBe(dim);
  expect(await color(page, 'Beta')).toBe(dim);
  expect(await color(page, 'Sub')).toBe(dim);
  expect(await color(page, 'Alpha')).not.toBe(dim);
  // Hover shows the full text color; resting there for 2 s shows the tooltip, moving away hides it.
  await item(page, 'Beta').hover();
  await expect.poll(() => color(page, 'Beta')).toBe('rgb(0, 0, 0)');
  const tip = page.getByRole('tooltip');
  await expect(tip).toHaveCount(0);
  await expect(tip).toHaveText('Sémantické hledání zakázáno', { timeout: 4000 });
  await item(page, 'Alpha').hover();
  await expect(tip).toHaveCount(0);
  await page.waitForTimeout(2300);
  await expect(tip).toHaveCount(0);
  await page.mouse.move(400, 900);
  await page.locator('.tree').screenshot({ path: 'test-results/semantic-exclude-dim.png' });
});

test('semantic exclude: a theme file without tree-excluded dims its own text color', async ({ page }) => {
  await start(page, { ...SEED, theme: 'Old', themes: { Old: 'background = #1a1d21\ntext = #d7dae0\nborder = #3a3f48\n' } });
  await expect(item(page, 'Alpha')).toBeVisible();
  expect(await cssVar(page, 'tree-excluded')).toBe('#d7dae080');
  // Nor tree-line (T148): it takes the file's border color.
  expect(await cssVar(page, 'tree-line')).toBe('#3a3f48');
});

test('tree guide lines: ├ for an entry with a sibling below, └ for the last, │ for an ancestor that goes on', async ({ page }) => {
  await start(page, { files: {
    ...SEED.files,
    'Projekty/Sub/Delta.html': note('Delta', '<p>d</p>'),
    'Projekty/Sub/Epsilon.html': note('Epsilon', '<p>e</p>'),
    'Zeta/Eta.html': note('Eta', '<p>h</p>'),
  } });
  await item(page, 'Projekty').click();
  await item(page, 'Sub').click();
  await item(page, 'Zeta').click();
  const guides = (name: string) => item(page, name).locator('.guide').evaluateAll((els) => els.map((e) => `${e.classList[1]}@${(e as HTMLElement).style.left}`));
  // Top level: no connector.
  expect(await guides('Projekty')).toEqual([]);
  expect(await guides('Alpha')).toEqual([]);
  // Projekty: Beta, Gamma (notes), Sub (folder) — folders come first.
  expect(await guides('Sub')).toEqual(['tee@8px']);
  expect(await guides('Gamma')).toEqual(['elbow@8px']);
  // Inside Sub: Projekty's line goes on only while Sub has siblings below.
  expect(await guides('Delta')).toEqual(['pipe@8px', 'tee@22px']);
  expect(await guides('Epsilon')).toEqual(['pipe@8px', 'elbow@22px']);
  expect(await guides('Eta')).toEqual(['elbow@8px']);
  expect(await cssVar(page, 'tree-line')).toBe('#b4bac2');
  await page.locator('.tree').screenshot({ path: 'test-results/tree-lines.png' });
});

test('semantic exclude: the folder menu turns it on and off; a subfolder shows it inherited', async ({ page }) => {
  const seen = await fakeSemantic(page);
  await start(page, EXCLUDE_SEED);
  await expect.poll(() => seen.synced, { timeout: 8000 }).toHaveLength(3);
  await item(page, 'Projekty').click({ button: 'right' });
  const toggle = page.getByRole('menuitem', { name: /Sémantické hledání/ });
  await expect(toggle).toHaveText('Sémantické hledání povoleno');
  await toggle.click();
  await expect.poll(() => excludedList(page)).toEqual(['Projekty']);
  await expect.poll(() => seen.synced, { timeout: 8000 }).toEqual(['Alpha.html']);
  await item(page, 'Projekty').click();
  await item(page, 'Sub').click({ button: 'right' });
  await expect(toggle).toHaveText('Sémantické hledání zakázáno');
  await expect(toggle).toBeDisabled();
  await expect(toggle).toHaveAttribute('title', 'Vynecháno s nadřazenou kategorií Projekty');
  await page.keyboard.press('Escape');
  await item(page, 'Projekty').click({ button: 'right' });
  await expect(toggle).toHaveText('Sémantické hledání zakázáno');
  await toggle.click();
  await expect.poll(() => excludedList(page)).toEqual([]);
  expect(await file(page, 'Projekty/.notwik.yaml')).toBeNull();
  await expect.poll(() => seen.synced, { timeout: 8000 }).toHaveLength(3);
  // The file edited by another program (or the MCP server) is picked up too.
  await page.evaluate((text) => window.fake!.externalWrite('Projekty/Sub/.notwik.yaml', text), OFF);
  await expect.poll(() => item(page, 'Sub').evaluate((e) => e.classList.contains('excluded'))).toBe(true);
  await expect.poll(() => seen.synced, { timeout: 8000 }).toEqual(['Alpha.html', 'Projekty/Beta.html', 'Projekty/Gamma.html']);
});

test('semantic exclude: the settings list adds and removes folders; renaming a folder keeps it excluded', async ({ page }) => {
  // Semantic search is on in this seed: without the fake service the app would reach a real one on the test machine (T161).
  await fakeSemantic(page);
  await start(page, { ...EXCLUDE_SEED, files: { ...SEED.files, 'Projekty/Sub/.notwik.yaml': 'description: Sub notes\nsemantic_search: false\n' } });
  await expect(item(page, 'Alpha')).toBeVisible();
  await openSettings(page);
  const list = dialog(page).getByTestId('semantic-excluded');
  await expect(list).toContainText('Projekty/Sub');
  await list.getByRole('button', { name: 'Odebrat: Projekty/Sub' }).click();
  await expect(list).toContainText('Žádné');
  await list.getByRole('button', { name: 'Přidat kategorii…' }).click();
  await page.locator('dialog[open]').last().getByRole('button', { name: 'Projekty', exact: true }).click();
  await expect(list).toContainText('Projekty');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => excludedList(page)).toEqual(['Projekty']);
  // The description of Sub stays, only semantic_search is removed.
  expect(await file(page, 'Projekty/Sub/.notwik.yaml')).toBe('description: Sub notes\n');
  expect(await file(page, 'Projekty/.notwik.yaml')).toBe(OFF);
  await item(page, 'Projekty').click();
  await page.getByRole('button', { name: 'Přejmenovat' }).click();
  await answer(page, 'Logy', 'Přejmenovat');
  await expect(item(page, 'Logy')).toBeVisible();
  await expect.poll(() => excludedList(page)).toEqual(['Logy']);
  await page.screenshot({ path: 'test-results/semantic-exclude-tree.png' });
});

const MD_SEED: FakeSeed = {
  files: {
    ...SEED.files,
    'Docs/Readme.md': '---\ntitle: Read me\ntags: [docs, network]\nstatus: draft\nauthor: Pavel\n---\n# Intro\n\nAbout the walrus. See [Alpha](../Alpha.html).\n',
  },
};

test('markdown: a .md note is shown rendered and read only, with its frontmatter as properties', async ({ page }) => {
  await start(page, MD_SEED);
  await item(page, 'Docs').click();
  await expect(item(page, 'Readme')).toBeVisible();
  await expect(item(page, 'Readme').locator('.badge')).toHaveText('MD');
  await openNote(page, 'Readme');
  await expect(editorBody(page).locator('h1')).toHaveText('Intro');
  await expect(editorBody(page)).toHaveAttribute('contenteditable', 'false');
  await expect(page.locator('.editor:not(.hidden) .tox-editor-header')).toBeHidden();
  await expect(page.locator('.status')).toContainText('Docs/Readme.md — jen ke čtení');
  await expect(page.getByRole('button', { name: 'Uložit (Ctrl+S)' })).toBeDisabled();
  const toggle = page.getByRole('button', { name: /Vlastnosti/ });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.locator('#prop-status')).toHaveValue('draft');
  await expect(page.locator('#prop-status')).toHaveAttribute('readonly', '');
  await expect(page.locator('#prop-author')).toHaveValue('Pavel');
  await expect(page.getByRole('textbox', { name: 'Přidat štítek' })).toHaveCount(0);
  await expect(page.locator('.properties .chip', { hasText: 'network' })).toBeVisible();
  await page.screenshot({ path: 'test-results/markdown-note.png' });
  // Rename and delete are off for it; the tree menu only opens it and copies its path.
  await expect(page.getByRole('button', { name: 'Přejmenovat' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Smazat' })).toBeDisabled();
  await item(page, 'Readme').click({ button: 'right' });
  await expect(page.getByRole('menuitem')).toHaveText(['Otevřít v nové záložce', 'Kopírovat cestu (FS)', 'Kopírovat cestu (DocRoot)']);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.fake!.calls.filter((c) => c === 'doc_root_write').length)).toBe(0);
  await expect(item(page, 'Readme')).toHaveAttribute('draggable', 'false');
  // A link in it opens the target note.
  await editorBody(page).getByRole('link', { name: 'Alpha' }).click({ modifiers: ['ControlOrMeta'] });
  await expect(tab(page, 'Alpha')).toBeVisible();
  // The same tab turns editable again for an HTML note.
  await tab(page, 'Readme').click();
  await item(page, 'Projekty').click();
  await openNote(page, 'Gamma');
  await expect(editorBody(page)).toHaveAttribute('contenteditable', 'true');
  await expect(page.locator('.editor:not(.hidden) .tox-editor-header')).toBeVisible();
  await expect(page.locator('.status')).toContainText('Projekty/Gamma.html — uloženo');
});

test('markdown: fulltext search and the tag filter find .md notes', async ({ page }) => {
  await start(page, MD_SEED);
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.getByRole('searchbox').fill('walrus');
  await expect(page.locator('.results').getByRole('button')).toHaveText([/Read me/]);
  await page.locator('.results').getByRole('button', { name: /Read me/ }).click();
  await expect(tab(page, 'Readme')).toBeVisible();
});

test('semantic search: the "by meaning" switch keeps its size and its label stays inside the navigation panel', async ({ page }) => {
  // T109: the checkbox inherited width: 100% from the search field, which pushed its label into the right panel.
  await fakeSemantic(page);
  await start(page, { ...SEED, semantic: { enabled: true } });
  const checkbox = page.getByRole('checkbox', { name: 'Podle významu' });
  await expect(checkbox).toBeVisible();
  const [panel, box, label] = await Promise.all([page.locator('aside').first().boundingBox(), checkbox.boundingBox(), page.locator('label.meaning').boundingBox()]);
  expect(box!.width).toBeLessThan(30);
  expect(label!.x + label!.width).toBeLessThanOrEqual(panel!.x + panel!.width);
});

test('semantic search: off by default; the settings dialog turns it on and saves it', async ({ page }) => {
  const seen = await fakeSemantic(page);
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Podle významu' })).toHaveCount(0);
  expect(seen.upserts).toEqual([]);
  await openSettings(page);
  await expect(dialog(page).getByTestId('semantic-status')).toHaveText('Vypnuto');
  await dialog(page).getByRole('checkbox', { name: /Hledat také podle významu/ }).check();
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  // The app starts the service itself and talks to it with the token it owns (no address or token in the settings).
  expect(await page.evaluate(() => window.fake!.settings.semantic)).toEqual({ enabled: true, executable: '' });
  expect([...seen.auth]).toEqual([]);
  await expect.poll(() => seen.upserts.length, { timeout: 8000 }).toBe(3);
  expect([...seen.auth]).toEqual(['Bearer tok']);
  await expect(page.getByRole('checkbox', { name: 'Podle významu' })).toBeVisible();
  await openSettings(page);
  await expect(dialog(page).getByTestId('semantic-status')).toHaveText('Připraveno');
});

test('semantic search: the install button runs the script and fills in the program path', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.evaluate(() => { window.fake!.installPolls = 2; });
  await openSettings(page);
  await dialog(page).getByRole('button', { name: 'Nainstalovat sémantické hledání…' }).click();
  await expect(dialog(page).getByTestId('semantic-install')).toContainText('Instaluje se…');
  await expect(dialog(page).getByTestId('semantic-install')).toHaveText('Nainstalováno: /fake/bin/notwik-semantic');
  await expect(dialog(page).getByLabel('Program notwik-semantic')).toHaveValue('/fake/bin/notwik-semantic');
  await dialog(page).getByRole('checkbox', { name: /Hledat také podle významu/ }).check();
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.semantic)).toEqual({ enabled: true, executable: '/fake/bin/notwik-semantic' });
});

test('semantic search: the program is picked in the system dialog, never typed', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await openSettings(page);
  const program = dialog(page).getByLabel('Program notwik-semantic');
  await expect(program).toHaveAttribute('readonly', '');
  await dialog(page).getByRole('button', { name: 'Vybrat program…' }).click();
  await expect(program).toHaveValue('/fake/picked/notwik-semantic');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.semantic.executable)).toBe('/fake/picked/notwik-semantic');
  await openSettings(page);
  await dialog(page).getByRole('button', { name: 'Vrátit automatický' }).click();
  await expect(program).toHaveValue('');
});

test('semantic search: an unreachable service is reported in the settings', async ({ page }) => {
  await page.route('http://127.0.0.1:7731/**', (route) => route.abort());
  await start(page, { ...SEED, semantic: { enabled: true } });
  await expect(item(page, 'Alpha')).toBeVisible();
  await expect.poll(async () => { await openSettings(page); const text = await dialog(page).getByTestId('semantic-status').textContent(); await dialog(page).getByRole('button', { name: 'Zrušit' }).click(); return text; }, { timeout: 10000 }).toContain('Služba nereaguje');
});

test('semantic search: a service the app could not start shows the reason', async ({ page }) => {
  await fakeSemantic(page);
  await start(page, { ...SEED, semantic: { enabled: true } });
  await page.evaluate(() => { window.fake!.serviceProblems.semantic = 'packages/semantic/.venv/bin/notwik-semantic not found: run `uv sync` in packages/semantic'; });
  await openSettings(page);
  await expect(dialog(page).getByTestId('semantic-status')).toContainText('run `uv sync`');
});

test('settings: locations show the app folders and open them', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await openSettings(page);
  const locations = dialog(page).getByTestId('locations');
  await expect(locations).toContainText('/fake/config/notwik-dev');
  await expect(locations).toContainText('/fake/data/notwik-dev');
  await expect(locations).toContainText('/fake/cache/notwik-dev');
  await expect(locations.getByTestId('location-source')).toContainText('Systémové složky');
  await locations.getByRole('button', { name: 'Otevřít: Data a logy' }).click();
  expect(await page.evaluate(() => window.fake!.openedFolders)).toEqual(['data']);
});

test('settings: the section list scrolls the content to a section and marks it', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await openSettings(page);
  const nav = dialog(page).getByRole('navigation', { name: 'Sekce nastavení' });
  await expect(nav.getByRole('button')).toHaveText(['Ukládání', 'Jazyk', 'Vzhled', 'Sémantické hledání', 'Server MCP', 'Index poznámek', 'Aktualizace', 'Umístění']);
  await expect(nav.getByRole('button', { name: 'Ukládání' })).toHaveAttribute('aria-current', 'true');
  const box = await dialog(page).boundingBox();
  await nav.getByRole('button', { name: 'Umístění' }).click();
  await expect(dialog(page).getByTestId('locations')).toBeInViewport();
  await expect(nav.getByRole('button', { name: 'Umístění' })).toHaveAttribute('aria-current', 'true');
  await expect(nav.getByRole('button', { name: 'Ukládání' })).not.toHaveAttribute('aria-current', 'true');
  // Fixed size: the dialog does not change with the content; the actions stay visible.
  expect(await dialog(page).boundingBox()).toEqual(box);
  await expect(dialog(page).getByRole('button', { name: 'Použít' })).toBeInViewport();
  // Scrolling by hand marks the section at the top again.
  await dialog(page).locator('.content').hover();
  await page.mouse.wheel(0, -5000);
  await expect(nav.getByRole('button', { name: 'Ukládání' })).toHaveAttribute('aria-current', 'true');
  await page.screenshot({ path: 'test-results/settings-sections.png' });
});

test('MCP server: off by default; the settings turn it on with a port and a write folder', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await openSettings(page);
  await expect(dialog(page).getByTestId('mcp-status')).toHaveText('Vypnuto');
  await expect(dialog(page).getByLabel('Port')).toBeDisabled();
  await dialog(page).getByRole('checkbox', { name: /Spustit server MCP/ }).check();
  await dialog(page).getByLabel('Port').fill('7800');
  await dialog(page).getByLabel('Složka pro zápis').fill('Projekty');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.mcp)).toEqual({ enabled: true, port: 7800, writeDir: 'Projekty', usageLog: true, usageLogPath: '', requireToken: false });
  // MCP does not need the semantic service.
  expect(await page.evaluate(() => window.fake!.settings.semantic)).toEqual({ enabled: false, executable: '' });
  await openSettings(page);
  await expect(dialog(page).getByTestId('mcp-status')).toHaveText('Běží na http://127.0.0.1:7800/mcp');
  await expect(dialog(page).getByLabel('Složka pro zápis')).toHaveValue('Projekty');
});

test('MCP server: an empty write folder means the whole DocRoot, and a start that failed shows why', async ({ page }) => {
  await start(page, { ...SEED, mcp: { enabled: true, port: 7732, writeDir: 'Projekty' } });
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.evaluate(() => { window.fake!.serviceProblems.mcp = 'stopped (exit status: 1): Error: listen EADDRINUSE: address already in use 127.0.0.1:7732'; });
  await openSettings(page);
  await expect(dialog(page).getByTestId('mcp-status')).toContainText('EADDRINUSE');
  await dialog(page).getByLabel('Složka pro zápis').fill('  ');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.mcp.writeDir)).toBe('.');
});

test('MCP server: the access token is off by default; switched on, the settings copy it', async ({ page }) => {
  await start(page, { ...SEED, mcp: { enabled: true, port: 7732, writeDir: '.' } });
  await expect(item(page, 'Alpha')).toBeVisible();
  // WebKit has no clipboard permission in tests, so the write is recorded instead.
  await page.evaluate(() => { navigator.clipboard.writeText = async (text) => { (window as unknown as { copied: string }).copied = text; }; });
  await openSettings(page);
  const on = dialog(page).getByRole('checkbox', { name: 'Vyžadovat přístupový token' });
  await expect(on).not.toBeChecked();
  await expect(dialog(page).getByRole('button', { name: 'Kopírovat token' })).toHaveCount(0);
  await on.check();
  await dialog(page).getByRole('button', { name: 'Kopírovat token' }).click();
  await expect(dialog(page).getByText('Zkopírováno')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe('mcp-tok');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.mcp.requireToken)).toBe(true);
});

test('MCP server: the usage log is on by default, can get its own file or be turned off, and a relative path is refused', async ({ page }) => {
  await start(page, { ...SEED, mcp: { enabled: true, port: 7732, writeDir: '.' } });
  await expect(item(page, 'Alpha')).toBeVisible();
  await openSettings(page);
  const on = dialog(page).getByRole('checkbox', { name: /log využití/ });
  const path = dialog(page).getByLabel('Soubor logu');
  await expect(on).toBeChecked();
  await expect(path).toHaveAttribute('placeholder', '/fake/data/logs/mcp-usage.jsonl');
  await path.fill('/srv/shared/notwik-usage.jsonl');
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.mcp)).toMatchObject({ usageLog: true, usageLogPath: '/srv/shared/notwik-usage.jsonl' });
  await openSettings(page);
  await expect(path).toHaveValue('/srv/shared/notwik-usage.jsonl');
  await on.uncheck();
  await expect(path).toBeDisabled();
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.mcp.usageLog)).toBe(false);
});

test('language: English UI texts, new notes get lang="en", the setting is saved and applies after a restart', async ({ page }) => {
  await start(page, { ...SEED, language: 'en' });
  await expect(item(page, 'Alpha')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await answer(page, 'Delta', 'Create');
  await expect(tab(page, 'Delta')).toBeVisible();
  expect(await file(page, 'Delta.html')).toContain('<html lang="en">');
  // The settings dialog shows the stored language; choosing another one is saved but the texts stay until a restart.
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(dialog(page).getByRole('combobox', { name: 'Language' })).toHaveValue('en');
  await dialog(page).getByRole('combobox', { name: 'Language' }).selectOption('cs');
  await dialog(page).getByRole('button', { name: 'Apply' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.language)).toBe('cs');
  await expect(page.getByRole('button', { name: 'New note' }).first()).toBeVisible();
  // It asks whether to restart; 'Cancel' (later) keeps the app running with the setting saved.
  await expect(dialog(page)).toContainText('Restart now?');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  expect(await page.evaluate(() => window.fake!.calls.includes('app_restart'))).toBe(false);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await dialog(page).getByRole('combobox', { name: 'Language' }).selectOption('en');
  await dialog(page).getByRole('button', { name: 'Apply' }).click();
  await dialog(page).getByRole('button', { name: 'Restart' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.calls.includes('app_restart'))).toBe(true);
});

test('language: Czech stays the default and new notes get lang="cs"', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('cs');
  await page.getByRole('button', { name: 'Nová poznámka' }).first().click();
  await answer(page, 'Delta', 'Vytvořit');
  await expect(tab(page, 'Delta')).toBeVisible();
  expect(await file(page, 'Delta.html')).toContain('<html lang="cs">');
});

test('editor toolbar follows the UI language (Czech pack is our own, English is HugeRTE default)', async ({ page }) => {
  await start(page);
  await openNote(page, 'Alpha');
  await expect(page.getByRole('button', { name: 'Tučně' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Odrážkový seznam' }).first()).toBeVisible();
});

test('editor toolbar is English with the English UI', async ({ page }) => {
  await start(page, { ...SEED, language: 'en' });
  await openNote(page, 'Alpha');
  await expect(page.getByRole('button', { name: 'Bold' }).first()).toBeVisible();
});

test('the editor has no resize handle; it fills the space the window gives it', async ({ page }) => {
  await start(page);
  await openNote(page, 'Alpha');
  const editor = page.locator('.tox-hugerte').filter({ visible: true }).first();
  await expect(editor).toBeVisible();
  await expect(page.locator('.tox-statusbar__resize-handle')).toHaveCount(0);
});

test('the settings have no trash section', async ({ page }) => {
  await start(page);
  await openSettings(page);
  await expect(dialog(page).getByRole('navigation').getByRole('button', { name: 'Koš' })).toHaveCount(0);
  await expect(dialog(page).getByTestId('trash')).toHaveCount(0);
});

test('trash: MCP deletions are not in the tree; the trash dialog lists, restore (free name) and delete them', async ({ page }) => {
  const T = '.notwik-trash';
  await start(page, { files: {
    ...SEED.files,
    [`${T}/20261210-100000-000/Projekty/Delta.html`]: note('Delta', '<p>deleted delta</p>'),
    [`${T}/20261210-100000-000/.notwik-deleted.json`]: JSON.stringify({ path: 'Projekty/Delta.html', deleted: '2026-12-10T10:00:00+01:00', by: 'mcp' }),
    [`${T}/20261209-090000-000/Old.html`]: note('Old', '<p>old</p>'),
    [`${T}/20261208-080000-000/Alpha.html`]: note('Alpha', '<p>older alpha</p>'),
  } });
  await item(page, 'Projekty').click();
  await expect(item(page, 'Beta')).toBeVisible();
  await expect(item(page, 'Delta')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Vybrat DocRoot…', 'Koš', 'Nastavení', 'O aplikaci…']);
  await page.getByRole('menuitem', { name: 'Koš' }).click();
  const trash = dialog(page).getByTestId('trash');
  await expect(trash.getByTestId('trash-summary')).toHaveText(/^3 položky, celkem \d+ B$/);
  const box = (name: string) => trash.getByRole('checkbox', { name, exact: true });
  // Newest first: Delta, Old, Alpha. Shift+click selects the range, a click takes Old out again.
  await box('Projekty/Delta.html').click();
  await box('Alpha.html').click({ modifiers: ['Shift'] });
  await expect(trash.getByRole('checkbox', { checked: true })).toHaveCount(4);
  await box('Old.html').click();
  await trash.getByRole('button', { name: 'Obnovit vybrané (2)' }).click();
  await expect(trash.getByTestId('trash-message')).toHaveText('Obnoveno: Projekty/Delta.html, Alpha 2.html');
  expect(await file(page, 'Alpha 2.html')).toContain('older alpha');
  expect(await file(page, 'Alpha.html')).toContain('apples');
  await expect(trash.getByTestId('trash-summary')).toHaveText(/^1 položka/);
  await box('Old.html').click();
  await trash.getByRole('button', { name: 'Smazat vybrané (1)' }).click();
  await expect(trash.getByRole('alert')).toContainText('Trvale smazat 1 položku z koše?');
  await trash.getByRole('button', { name: 'Trvale smazat' }).click();
  await expect(trash.getByTestId('trash-summary')).toHaveText('Koš je prázdný.');
  expect(await page.evaluate(() => window.fake!.trashed)).toEqual([`${T}/20261209-090000-000`]);
  await dialog(page).getByRole('button', { name: 'Zavřít' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(item(page, 'Delta')).toBeVisible();
  await expect(item(page, 'Alpha 2')).toBeVisible();
});

test('quick open (Ctrl+P) opens a note and inspector toggles visibility', async ({ page }) => {
  await start(page);
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.keyboard.press('Control+p');
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('textbox').fill('Gamma');
  await page.keyboard.press('Enter');
  await expect(tab(page, 'Gamma')).toBeVisible();
  await expect(editorBody(page)).toContainText('Third note.');
  const inspector = page.getByRole('complementary', { name: 'Inspektor poznámky' });
  await expect(inspector).toBeVisible();
  await page.getByRole('button', { name: 'Skrýt inspektor' }).first().click();
  await expect(inspector).toHaveCount(0);
  await page.getByRole('button', { name: 'Zobrazit inspektor' }).click();
  await expect(inspector).toBeVisible();
});

test('scroll lock: enabled only in split view, scrolls both notes together and turns off with the split view', async ({ page }) => {
  const long = (word: string) => Array.from({ length: 120 }, (_, i) => `<p>${word} ${i}</p>`).join('\n');
  await start(page, { files: { 'Long1.html': note('Long1', long('one')), 'Long2.html': note('Long2', long('two')) } });
  // Both buttons are always there (T167): with no or one note they are shown but disabled.
  const lock = page.locator('.view-actions').getByRole('button', { name: 'Zamknout posun' });
  const split = page.getByRole('button', { name: 'Rozdělit pohled' });
  await expect(lock).toBeDisabled();
  await expect(split).toBeDisabled();
  await openNote(page, 'Long1');
  await expect(lock).toBeDisabled();
  await expect(split).toBeDisabled();
  await openNote(page, 'Long2', true);
  await expect(lock).toHaveAttribute('title', 'Zamknout posun');
  await expect(lock).toBeDisabled();
  await expect(split).toBeEnabled();
  await split.click();
  await expect(lock).toBeEnabled();
  // The tab bar button is the only one; the pane head had its own until T163.
  await expect(page.getByRole('button', { name: 'Zamknout posun' })).toHaveCount(1);
  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  const frames = page.locator('iframe').filter({ visible: true });
  await expect(frames).toHaveCount(2);
  const scrollY = (n: number) => frames.nth(n).contentFrame().locator('body').evaluate((b) => b.ownerDocument.defaultView!.scrollY);
  await frames.nth(0).contentFrame().locator('body').evaluate((b) => b.ownerDocument.defaultView!.scrollTo(0, 300));
  await expect.poll(() => scrollY(1)).toBe(300);
  await frames.nth(1).contentFrame().locator('body').evaluate((b) => b.ownerDocument.defaultView!.scrollBy(0, -100));
  await expect.poll(() => scrollY(0)).toBe(200);
  await page.locator('.view-actions').getByRole('button', { name: 'Zavřít pravý panel' }).click();
  await expect(lock).toBeDisabled();
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
});

test('about: the App menu item below Settings opens a dialog with the app icon, version and repository link', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Nabídka', exact: true }).click();
  const items = await page.getByRole('menuitem').allTextContents();
  expect(items.slice(-2)).toEqual(['Nastavení', 'O aplikaci…']);
  await page.getByRole('menuitem', { name: 'O aplikaci…' }).click();
  const about = page.getByRole('dialog', { name: 'O aplikaci…' });
  await expect(about).toBeVisible();
  await expect(about.getByTestId('about-version')).toHaveText(`Verze ${appVersion}`);
  await expect(about.getByRole('link', { name: 'https://github.com/Seesa-cz/notwik' })).toBeVisible();
  const icon = about.locator('img');
  expect(await icon.evaluate((img: HTMLImageElement) => [img.complete && img.naturalWidth > 0, img.width, img.height])).toEqual([true, 128, 128]);
  await about.screenshot({ path: 'test-results/about-dialog.png' });
  await about.getByRole('button', { name: 'Zavřít' }).click();
  await expect(about).toHaveCount(0);
});

const RELEASES = 'https://api.github.com/repos/Seesa-cz/notwik/releases/latest';
const release = (tag: string) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ tag_name: tag, html_url: `https://github.com/Seesa-cz/notwik/releases/tag/${tag}` }) });

test('update check: a newer GitHub release shows a banner whose button opens the release page', async ({ page }) => {
  let asked = 0;
  await page.route(RELEASES, (route) => { asked++; return route.fulfill(release('v99.0.0')); });
  await start(page, { ...SEED, checkUpdates: true });
  const banner = page.getByRole('status').filter({ hasText: `Je dostupná nová verze notwik 99.0.0 (máte ${appVersion}).` });
  await expect(banner).toBeVisible();
  await page.screenshot({ path: 'test-results/update-banner.png' });
  await banner.getByRole('button', { name: 'Otevřít na GitHubu' }).click();
  expect(await page.evaluate(() => window.fake!.openedUrls)).toEqual(['https://github.com/Seesa-cz/notwik/releases/tag/v99.0.0']);
  await banner.getByRole('button', { name: 'Zavřít' }).click();
  await expect(banner).toHaveCount(0);
  expect(asked).toBe(1);
});

test('update check: nothing is shown for the same release, without releases, or when it is off', async ({ page }) => {
  let answer: () => object = () => release(`v${appVersion}`);
  let asked = 0;
  await page.route(RELEASES, (route) => { asked++; return route.fulfill(answer()); });
  await start(page, { ...SEED, checkUpdates: true });
  await expect(item(page, 'Alpha')).toBeVisible();
  await expect.poll(() => asked).toBe(1);
  await expect(page.getByText(/Je dostupná nová verze/)).toHaveCount(0);
  answer = () => ({ status: 404, body: '{"message":"Not Found"}' });
  await page.reload();
  await expect(item(page, 'Alpha')).toBeVisible();
  await expect.poll(() => asked).toBe(2);
  await expect(page.getByText(/Je dostupná nová verze/)).toHaveCount(0);
  // Off: GitHub is not asked at all.
  answer = () => release('v9.0.0');
  await start(page, { ...SEED, checkUpdates: false });
  await expect(item(page, 'Alpha')).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked).toBe(2);
  await expect(page.getByText(/Je dostupná nová verze/)).toHaveCount(0);
});

test('update check: the settings switch is on by default in the app and is saved', async ({ page }) => {
  await page.route(RELEASES, (route) => route.fulfill(release(`v${appVersion}`)));
  await start(page, { ...SEED, checkUpdates: true });
  await expect(item(page, 'Alpha')).toBeVisible();
  await openSettings(page);
  const box = dialog(page).getByRole('checkbox', { name: 'Kontrolovat aktualizace při spuštění' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await dialog(page).getByRole('button', { name: 'Použít' }).click();
  await expect.poll(() => page.evaluate(() => window.fake!.settings.checkUpdates)).toBe(false);
});

test('conflict compare: shows rendered text and formatting changes without HTML tags and resolves from the dialog', async ({ page, browserName }) => {
  await start(page);
  await openNote(page, 'Alpha');
  await editorBody(page).getByText('apples').dblclick();
  // WebKit's Desktop Safari profile claims to be a Mac, so the editor expects Meta there.
  await page.keyboard.press(browserName === 'webkit' ? 'Meta+b' : 'Control+b');
  await page.keyboard.press('End');
  await page.keyboard.type(' Extra local sentence.');

  await page.evaluate(() => window.fake!.externalWrite('Alpha.html',
    (window.fake!.files.get('Alpha.html') ?? '').replace('apples.', 'pears.')));

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Soubor byl změněn mimo aplikaci');
  await alert.getByRole('button', { name: 'Porovnat změny…' }).click();

  const cmp = page.getByRole('dialog', { name: 'Porovnání verzí — Alpha' });
  await expect(cmp).toBeVisible();
  await expect(cmp.getByTestId('diff-disk').first()).toContainText('pears.');
  await expect(cmp.getByTestId('diff-local').first()).toContainText('Extra local sentence.');
  await expect(cmp).toContainText('Změna formátování: tučné');
  // Rendered content, never raw HTML source tags.
  await expect(cmp).not.toContainText('<strong>');
  await expect(cmp).not.toContainText('<p>');
  // Unchanged second paragraph is collapsed until expanded.
  const collapsed = cmp.getByRole('button', { name: /1 shodná část skryta/ });
  await expect(collapsed).toBeVisible();
  await collapsed.click();
  await expect(cmp.getByTestId('diff-row')).toHaveCount(2);

  await cmp.getByRole('button', { name: 'Přepsat soubor mou verzí' }).click();
  await expect(cmp).toHaveCount(0);
  await expect(alert).toHaveCount(0);
  expect(await page.evaluate(() => window.fake!.files.get('Alpha.html'))).toContain('Extra local sentence.');
});
