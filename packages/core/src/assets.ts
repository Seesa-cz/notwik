// Raster images of a note in '<note>.assets/' (D2) and their display URLs inside the editor.
import { relativeHref, resolveHref } from './links';
import { assetsDirFor, dirname, fileStemFromTitle, joinDocRootPath, basename, uniqueName } from './paths';
import type { Storage } from './storage';

const EXT_BY_TYPE: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

export const isRasterType = (mime: string): boolean => mime in EXT_BY_TYPE;

/** Stores an image under a free name in the note's assets folder. Returns the DocRoot path. */
export async function addAsset(storage: Storage, notePath: string, fileName: string, mime: string, data: Uint8Array): Promise<string> {
  const ext = EXT_BY_TYPE[mime];
  if (!ext) throw new Error(`unsupported image type: ${mime}`);
  const dir = assetsDirFor(notePath);
  const stem = fileStemFromTitle(fileName.replace(/\.[^.]*$/, '').replace(/^\.+/, '') || 'image');
  const taken = (await storage.list()).filter((e) => dirname(e.path) === dir).map((e) => basename(e.path));
  const path = joinDocRootPath(dir, uniqueName(`${stem}.${ext}`, taken));
  await storage.writeBinary(path, data);
  return path;
}

/** `root` is the webview URL serving the DocRoot, ending with '/'. */
function noteBase(notePath: string, root: string): string {
  return root + dirname(notePath).split('/').filter(Boolean).map((s) => `${encodeURIComponent(s)}/`).join('');
}

/** Makes relative image sources loadable in the editor by prefixing the note's folder URL. */
export function localizeImages(html: string, notePath: string, root: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const base = noteBase(notePath, root);
  let changed = false;
  for (const img of template.content.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src')!;
    if (resolveHref(notePath, src)) {
      img.setAttribute('src', base + src);
      changed = true;
    }
  }
  return changed ? template.innerHTML : html;
}

/** Inverse of localizeImages; images copied from a note in another folder get a relative path from this one. */
export function unlocalizeImages(html: string, notePath: string, root: string): string {
  if (!html.includes(root)) return html;
  const own = html.split(noteBase(notePath, root)).join('');
  const rest = own.split(root);
  return rest.reduce((out, piece) => {
    const end = piece.search(/["'\s<>)]|$/);
    const target = piece.slice(0, end).split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } }).join('/');
    return out + (target ? relativeHref(notePath, target) : '') + piece.slice(end);
  });
}
