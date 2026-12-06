import { describe, expect, it } from 'vitest';
import { checkHtmlProfile } from '../src/index';

const messages = (html: string) => checkHtmlProfile(html).issues.map((i) => i.message);

describe('checkHtmlProfile', () => {
  it('accepts a clean note without issues and leaves it unchanged', () => {
    const html = '<h1>T</h1><p>Status: <span class="nw-green"><strong>OK</strong></span></p><div class="nw-bg-amber nw-warn"><strong>Warning:</strong> x</div>';
    const r = checkHtmlProfile(html);
    expect(r.issues).toEqual([]);
    expect(r.html).toBe(html);
  });

  it('removes active content and reports it', () => {
    const r = checkHtmlProfile('<p onclick="x()">a</p><script>alert(1)</script>');
    expect(r.html).toBe('<p>a</p>');
    expect(r.issues[0].message).toMatch(/Disallowed content/);
  });

  it('turns inline colors into classes and reports each change', () => {
    const r = checkHtmlProfile('<p><span style="color:#ff0000">r</span></p>');
    expect(r.html).toBe('<p><span class="nw-red">r</span></p>');
    expect(r.issues.map((i) => i.message).join()).toMatch(/nw-red/);
  });

  it('warns about unknown classes, doubled colors, invisible white text, style elements and foreign styles', () => {
    expect(messages('<span class="nw-purpl">x</span>').join()).toMatch(/Unknown palette classes: nw-purpl/);
    expect(messages('<span class="nw-red nw-blue">x</span>').join()).toMatch(/more than one text color/);
    expect(messages('<span class="nw-white">x</span>').join()).toMatch(/invisible/);
    expect(messages('<div class="nw-bg-black"><span class="nw-white">x</span></div>')).toEqual([]);
    expect(messages('<style>p{color:red}</style><p>a</p>').join()).toMatch(/<style>/);
    expect(messages('<p style="margin: 4px; text-align: center">a</p>').join()).toMatch(/margin/);
  });
});
