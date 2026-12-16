// Raster images of a note in '<note>.assets/' (D2) and their display URLs inside the editor.
import { assertPathLength } from './doc-root-ops';
import { decodeSegment, relativeHref, resolveHref } from './links';
import { assetsDirFor, childNames, dirname, fileStemFromTitle, joinDocRootPath, uniqueName } from './paths';
import type { Storage } from './storage';

const EXT_BY_TYPE: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

const TYPE_BY_EXT: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
};

export const isRasterType = (mime: string): boolean => mime in EXT_BY_TYPE;

/** MIME type of an image file name the app accepts (rasters and SVG), or null. */
export function imageTypeOfName(name: string): string | null {
  return TYPE_BY_EXT[/\.([^./]+)$/.exec(name)?.[1].toLowerCase() ?? ''] ?? null;
}

/** Stores an image under a free name in the note's assets folder. Returns the DocRoot path. */
export async function addAsset(storage: Storage, notePath: string, fileName: string, mime: string, data: Uint8Array): Promise<string> {
  const ext = EXT_BY_TYPE[mime];
  if (!ext) throw new Error(`unsupported image type: ${mime}`);
  const dir = assetsDirFor(notePath);
  const stem = fileStemFromTitle(fileName.replace(/\.[^.]*$/, '').replace(/^\.+/, '') || 'image');
  const path = joinDocRootPath(dir, uniqueName(`${stem}.${ext}`, childNames(await storage.list(), dir)));
  assertPathLength(storage.root, path);
  await storage.writeBinary(path, data);
  return path;
}

/** `root` is the webview URL serving the DocRoot, ending with '/'. */
function noteBase(notePath: string, root: string): string {
  return root + dirname(notePath).split('/').filter(Boolean).map((s) => `${encodeURIComponent(s)}/`).join('');
}

/** Makes relative image sources loadable in the editor by prefixing the note's folder URL. */
export function localizeImages(html: string, notePath: string, root: string): string {
  if (!/<img\b/i.test(html)) return html;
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
    const target = piece.slice(0, end).split('/').map(decodeSegment).join('/');
    return out + (target ? relativeHref(notePath, target) : '') + piece.slice(end);
  });
}
