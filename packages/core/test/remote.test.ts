import { describe, expect, it } from 'vitest';
import { BLOCKED_PREFIX, blockRemote, restoreRemote, sanitizeBody } from '../src';

const REMOTE = [
  '<img src="https://t.example/p.gif?a=1&amp;b=2">',
  '<img src="//t.example/p.png">',
  '<img srcset="https://t.example/1.png 1x, https://t.example/2.png 2x">',
  '<video poster="http://t.example/v.jpg"></video>',
  '<div style="background-image: url(\'https://t.example/bg.png\')">x</div>',
  '<style>@import "https://t.example/a.css"; .a { background: url(https://t.example/b.png); }</style>',
  '<svg><image href="https://t.example/i.png"></image><rect fill="url(https://t.example/f.svg#a)"></rect></svg>',
  '<table><tbody><tr><td background="https://t.example/td.png">c</td></tr></tbody></table>',
];

describe('remote content blocking', () => {
  it('prefixes every loading URL and restores the original', () => {
    for (const html of REMOTE) {
      const r = blockRemote(html);
      expect(r.blocked, html).toBeGreaterThan(0);
      const unblocked = r.html.split(BLOCKED_PREFIX);
      // Every occurrence of the tracker host is directly preceded by the prefix.
      expect(unblocked[0], html).not.toContain('t.example');
      expect(restoreRemote(r.html).match(/t\.example/g)!.length).toBe(html.match(/t\.example/g)!.length);
      expect(restoreRemote(r.html)).not.toContain(BLOCKED_PREFIX);
    }
  });

  it('leaves links, relative and data URLs and plain text alone', () => {
    const html = '<p>see https://x.example and x-notwik-blocked: <a href="https://x.example/">l</a></p>'
      + '<img src="Note.assets/a.png"><img src="data:image/png;base64,AA=="><svg><rect fill="url(#g1)"/></svg>';
    expect(blockRemote(html)).toEqual({ html, blocked: 0 });
    expect(restoreRemote(html)).toBe(html);
  });

  it('sees through CSS escapes and whitespace inside URLs', () => {
    expect(blockRemote('<div style="background:url(\'\\68ttps://t.example/a\')">x</div>').blocked).toBe(1);
    expect(blockRemote('<img src="ht\ntps://t.example/a">').blocked).toBe(1);
  });

  it('survives a copy and paste through the sanitizer when restored first', () => {
    const blocked = blockRemote('<img src="https://t.example/p.png">').html;
    expect(sanitizeBody(restoreRemote(blocked))).toContain('src="https://t.example/p.png"');
  });
});
