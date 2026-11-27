// T3 acceptance criteria (spec T2 §5) for both editor candidates; writes a diff report per editor and browser.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { joinNote, splitNote } from '../src/note';

const EDITORS = ['tiptap', 'hugerte'] as const;
const PRESERVE_SELECTORS = ['style', '.card', 'details', 'notwik-unknown', 'p.head-styled', 'table', 'ul', 'img'];

test('note head and body split is byte-exact', () => {
  const source = readFileSync(new URL('../fixtures/sample-note.html', import.meta.url), 'utf8');
  expect(joinNote(splitNote(source))).toBe(source);
});

async function open(page: Page, editor: string): Promise<void> {
  await page.goto(`/${editor}.html`);
  await page.waitForFunction(() => window.spikeReady === true, null, { timeout: 30_000 });
}

for (const editor of EDITORS) {
  test.describe(editor, () => {
    test('round-trip, SVG, protected HTML, edit, paste', async ({ page }, info) => {
      const report: Record<string, unknown> = { editor, browser: info.project.name };
      await open(page, editor);

      // C1: load + save without edits
      const rt = await page.evaluate(() => {
        const original = window.spikeUtil.sanitize(window.spikeUtil.sampleBody());
        const out1 = window.spike!.getBody();
        window.spike!.setBody(out1);
        const out2 = window.spike!.getBody();
        return {
          original,
          out1,
          roundTripDiff: window.spikeUtil.diffHtml(original, out1),
          idempotenceDiff: window.spikeUtil.diffHtml(out1, out2),
        };
      });
      Object.assign(report, { output: rt.out1, roundTripDiff: rt.roundTripDiff, idempotenceDiff: rt.idempotenceDiff });

      // C2 + C3: SVG and foreign HTML preserved (per element, canonical form)
      const preserved = await page.evaluate(({ original, out1, selectors }) => {
        const parse = (html: string) => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
        const a = parse(original);
        const b = parse(out1);
        const check = (sel: string) => {
          const ea = Array.from(a.querySelectorAll(sel)).map((e) => window.spikeUtil.canonical(e.outerHTML).join('\n'));
          const eb = Array.from(b.querySelectorAll(sel)).map((e) => window.spikeUtil.canonical(e.outerHTML).join('\n'));
          return { selector: sel, expected: ea.length, found: eb.length, identical: ea.filter((x) => eb.includes(x)).length };
        };
        return [check('svg'), ...selectors.map(check)];
      }, { original: rt.original, out1: rt.out1, selectors: PRESERVE_SELECTORS });
      report.preserved = preserved;

      // C1b: edit one paragraph by real typing, diff against the unedited round-trip output
      await page.evaluate(() => window.spike!.selectText('EDITME'));
      // TipTap applies focus() in the next animation frame; let both editors settle before typing.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.keyboard.type('EDITED');
      const edit = await page.evaluate((out1) => {
        const out = window.spike!.getBody();
        return window.spikeUtil.diffHtml(out1, out);
      }, rt.out1);
      report.editDiff = edit;

      // C4: paste foreign HTML through the editor's paste pipeline
      const pasted = await page.evaluate(() => {
        const before = window.spike!.getBody();
        window.spike!.paste(window.spikeUtil.pasteFragment());
        const after = window.spike!.getBody();
        return { added: window.spikeUtil.diffHtml(before, after).filter((l) => l.startsWith('+')), after };
      });
      report.pasteAdded = pasted.added;

      mkdirSync('report', { recursive: true });
      writeFileSync(`report/${editor}-${info.project.name}.json`, JSON.stringify(report, null, 2));

      expect.soft(rt.roundTripDiff, 'C1 round-trip without edits is lossless').toEqual([]);
      expect.soft(rt.idempotenceDiff, 'C1 second round-trip is stable').toEqual([]);
      for (const p of preserved) {
        expect.soft(p.identical, `C2/C3 ${p.selector} preserved`).toBe(p.expected);
      }
      expect.soft(edit.length, 'C1 edit produced a change').toBeGreaterThan(0);
      expect.soft(edit.filter((l) => !/EDITME|EDITED/.test(l)), 'C1 only the edited paragraph changed').toEqual([]);
      const pastedHtml = pasted.after;
      expect.soft(pastedHtml, 'C4 pasted text present').toContain('Pasted report');
      expect.soft(pasted.added.some((l) => l.includes('color: rgb(192, 0, 0)')), 'C4 pasted color kept').toBe(true);
      expect.soft(pasted.added.some((l) => l.includes('<b>') || l.includes('<strong>')), 'C4 pasted bold kept').toBe(true);
      expect.soft(pasted.added.some((l) => l.includes('<table')), 'C4 pasted table kept').toBe(true);
      for (const bad of ['<script', 'onclick', 'onerror', 'javascript:', '<iframe']) {
        expect.soft(pastedHtml, `C4 sanitized: no ${bad}`).not.toContain(bad);
      }
    });
  });
}
