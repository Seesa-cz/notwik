import { describe, expect, it } from 'vitest';
import {
  PathError, assetsDirFor, basename, dirname, fileStemFromTitle, invalidNameReason, invalidPathReason, isNotePath,
  joinDocRootPath, noteFileName, noteStem, normalizeDocRootPath, remapPath, uniqueName,
} from '../src/index';

describe('DocRoot paths', () => {
  it('normalizes separators and dots', () => {
    expect(normalizeDocRootPath('a\\b//./c.html')).toBe('a/b/c.html');
    expect(joinDocRootPath('a', 'b/', 'c.html')).toBe('a/b/c.html');
    expect(dirname('a/b/c.html')).toBe('a/b');
    expect(dirname('c.html')).toBe('');
    expect(basename('a/b/c.html')).toBe('c.html');
  });

  it('rejects absolute paths and parent references', () => {
    for (const p of ['/etc/passwd', 'C:\\x', 'c:/x', 'a/../../b']) expect(() => normalizeDocRootPath(p)).toThrow(PathError);
  });
});

describe('names', () => {
  it('validates names against Windows and OneDrive rules', () => {
    expect(invalidNameReason('Plán V1.html')).toBeNull();
    expect(invalidNameReason('a:b')).toBe('forbidden character');
    expect(invalidNameReason(' a')).toBe('leading or trailing space');
    expect(invalidNameReason('a.')).toBe('trailing dot');
    expect(invalidNameReason('CON.html')).toBe('reserved Windows name');
    expect(invalidNameReason('~$doc.html')).toBe('reserved OneDrive name');
    expect(invalidNameReason('desktop.ini')).toBe('reserved OneDrive name');
  });

  it('checks every segment and the full OneDrive path length', () => {
    expect(invalidPathReason('ok/also ok.html')).toBeNull();
    expect(invalidPathReason('bad|dir/x.html')).toBe('forbidden character: bad|dir');
    expect(invalidPathReason('../x.html')).toMatch(/not allowed/);
    expect(invalidPathReason('x'.repeat(390) + '.html', 'Notes/DocRoot')).toBe('path longer than 400 characters');
  });

  it('builds file names from titles', () => {
    expect(fileStemFromTitle('Plán: V1 / V2?')).toBe('Plán- V1 - V2-');
    expect(fileStemFromTitle('  end with dots... ')).toBe('end with dots');
    expect(fileStemFromTitle('   ')).toBe('Untitled');
    expect(fileStemFromTitle('con')).toBe('con-note');
    expect(noteFileName('Topic')).toBe('Topic.html');
    expect(invalidNameReason(noteFileName('a"b*c<d>e|f\\g'))).toBeNull();
  });

  it('finds a unique name case-insensitively', () => {
    expect(uniqueName('Topic.html', ['other.html'])).toBe('Topic.html');
    expect(uniqueName('Topic.html', ['topic.html', 'Topic 2.html'])).toBe('Topic 3.html');
  });

  it('recognizes notes and their assets folders', () => {
    expect(isNotePath('a/B.HTML')).toBe(true);
    expect(isNotePath('a/b.png')).toBe(false);
    expect(assetsDirFor('dir/Topic.html')).toBe('dir/Topic.assets');
  });

  it('gives the note name without extension and remaps moved paths', () => {
    expect(noteStem('a/b/Topic.HTM')).toBe('Topic');
    expect(noteStem('Top.ic.html')).toBe('Top.ic');
    expect(noteStem('')).toBe('');
    expect(remapPath('a/b/c.html', 'a/b', 'x')).toBe('x/c.html');
    expect(remapPath('a/bc.html', 'a/b', 'x')).toBe('a/bc.html');
  });
});
