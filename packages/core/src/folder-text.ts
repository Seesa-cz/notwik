// Usage text of a folder (D57): plain text in a hidden file inside the folder. An empty text removes the file.
import { joinDocRootPath } from './paths';
import type { Storage } from './storage';

export const FOLDER_TEXT_FILE = '.notwik-folder.txt';

/** The text of `dir` ('' = the DocRoot), or '' when it has none. */
export async function readFolderText(storage: Storage, dir: string): Promise<string> {
  const path = joinDocRootPath(dir, FOLDER_TEXT_FILE);
  if (!(await storage.list()).some((e) => e.kind === 'file' && e.path === path)) return '';
  return storage.readText(path);
}

/** Stores the text of `dir`; blank text removes the file. */
export async function writeFolderText(storage: Storage, dir: string, text: string): Promise<void> {
  const path = joinDocRootPath(dir, FOLDER_TEXT_FILE);
  if (text.trim() === '') {
    if ((await storage.list()).some((e) => e.kind === 'file' && e.path === path)) await storage.remove(path);
    return;
  }
  await storage.writeText(path, text);
}
