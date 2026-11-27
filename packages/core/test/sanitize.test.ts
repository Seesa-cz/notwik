import { describe, expect, it } from 'vitest';
import { sanitizeBody, splitNote } from '../src/index';

import sampleNote from './fixtures/sample-note.html?raw';
import pasteFragment from './fixtures/paste-fragment.html?raw';

describe('sanitizeBody', () => {
  it('removes active content from pasted HTML', () => {
    const out = sanitizeBody(pasteFragment);
    for (const bad of ['<script', 'onclick', 'onerror', 'javascript:', '<iframe', '<meta']) {
      expect(out).not.toContain(bad);
    }
    expect(out).toContain('href="https://example.com/"');
    expect(out).toContain('style="background-color: #fff2cc"');
  });

  it('keeps style blocks, classes, data attributes, custom elements and inline SVG', () => {
    const out = sanitizeBody(splitNote(sampleNote).body);
    expect(out).toContain('<style>.card');
    expect(out).toContain('class="card"');
    expect(out).toContain('data-note="kept"');
    expect(out).toContain('<notwik-unknown data-x="1">');
    expect(out).toContain('<linearGradient id="g1"');
    expect(out).toContain('<details>');
  });
});
