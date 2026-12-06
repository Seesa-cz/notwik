// Theme file format: `key = #color` lines. Pure text handling; the key list belongs to the caller.

export type ThemeWarningKind = 'no-equals' | 'unknown-key' | 'invalid-value' | 'duplicate-key';
export interface ThemeFileWarning { line: number; kind: ThemeWarningKind; key: string }
export interface ParsedTheme { values: Record<string, string>; warnings: ThemeFileWarning[] }

const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Reads a theme file. A line is a comment (`#`), empty, or `key = value` with a `#rgb`, `#rrggbb` or `#rrggbbaa` value.
 * A bad line is reported with its number and ignored; a repeated key is dropped altogether, so it falls back to the default.
 */
export function parseThemeFile(text: string, keys: readonly string[]): ParsedTheme {
  const values: Record<string, string> = {};
  const warnings: ThemeFileWarning[] = [];
  const seen = new Set<string>();
  text.replace(/^﻿/, '').split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const content = raw.trim();
    if (content === '' || content.startsWith('#')) return;
    const eq = content.indexOf('=');
    if (eq < 0) { warnings.push({ line, kind: 'no-equals', key: '' }); return; }
    const key = content.slice(0, eq).trim();
    const value = content.slice(eq + 1).trim();
    if (!keys.includes(key)) { warnings.push({ line, kind: 'unknown-key', key }); return; }
    if (seen.has(key)) {
      delete values[key];
      warnings.push({ line, kind: 'duplicate-key', key });
      return;
    }
    seen.add(key);
    if (!COLOR.test(value)) { warnings.push({ line, kind: 'invalid-value', key }); return; }
    values[key] = value;
  });
  return { values, warnings };
}

/** Writes a theme file: header comment lines, then every key with its own comment line above it. */
export function themeFileText(header: string[], items: { key: string; value: string; comment: string }[]): string {
  const lines = header.map((h) => `# ${h}`);
  for (const { key, value, comment } of items) lines.push('', `# ${comment}`, `${key} = ${value}`);
  return `${lines.join('\n')}\n`;
}

/** True when a `#rgb`, `#rrggbb` or `#rrggbbaa` color is dark (perceived brightness below one half; alpha is ignored). */
export function colorIsDark(value: string): boolean {
  if (!COLOR.test(value)) return false;
  let hex = value.slice(1);
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
}
