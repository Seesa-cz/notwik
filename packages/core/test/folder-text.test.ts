import { describe, expect, it } from 'vitest';
import { readFolderText, writeFolderText } from '../src';
import { MemoryStorage } from './memory-storage';

describe('folder text', () => {
  it('is empty until written, then read back from a hidden file in the folder', async () => {
    const s = new MemoryStorage({ 'sub/A.html': 'x' });
    expect(await readFolderText(s, 'sub')).toBe('');
    await writeFolderText(s, 'sub', 'Notes about X');
    expect(await readFolderText(s, 'sub')).toBe('Notes about X');
    expect(s.files.has('sub/.notwik-folder.txt')).toBe(true);
  });

  it('works for the DocRoot itself', async () => {
    const s = new MemoryStorage();
    await writeFolderText(s, '', 'root text');
    expect(s.files.get('.notwik-folder.txt')).toBe('root text');
  });

  it('removes the file when the text is blank, and tolerates a missing one', async () => {
    const s = new MemoryStorage({ 'sub/.notwik-folder.txt': 'old' });
    await writeFolderText(s, 'sub', '  \n');
    expect(s.files.has('sub/.notwik-folder.txt')).toBe(false);
    await writeFolderText(s, 'sub', '');
  });
});
