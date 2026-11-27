// Pasting and dropping image files: raster images are stored as assets, SVG files are inlined (D2).
import { isRasterType, sanitizeBody } from '@notwik/core';
import type { Editor } from 'hugerte';

export interface ImageOptions {
  /** Stores the file and returns the src to insert, or null when it could not be stored. */
  save: (file: File) => Promise<string | null>;
  /** Reads an image behind a file: URI, or returns null when that is not possible. */
  read: (uri: string) => Promise<File | null>;
}

const SVG_TYPE = 'image/svg+xml';

const imageFiles = (data: DataTransfer | null | undefined): File[] =>
  Array.from(data?.files ?? []).filter((f) => isRasterType(f.type) || f.type === SVG_TYPE);

/** Copied rich text may carry a rendering of itself as a file; only a lone image counts as an image. */
function isImageOnly(data: DataTransfer): boolean {
  const html = data.getData('text/html');
  if (!html) return true;
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  return !body.textContent!.trim() && body.querySelectorAll('img').length === 1;
}

export async function insertImageFiles(editor: Editor, files: File[], options: ImageOptions): Promise<void> {
  for (const file of files) {
    if (file.type === SVG_TYPE) {
      const svg = sanitizeBody((await file.text()).replace(/^[\s\S]*?(?=<svg[\s>])/i, ''));
      editor.insertContent(svg);
    } else {
      const src = await options.save(file);
      if (src !== null) editor.insertContent(`<img src="${editor.dom.encode(src)}" alt="">`);
    }
  }
}

const FILE_URI_RE = /file:\/\/(?:(?!file:\/\/)\S)+/gi;
const IMAGE_NAME_RE = /\.(png|jpe?g|gif|webp|svg)$/i;

async function fetchImage(url: string): Promise<File | null> {
  const blob = await (await fetch(url)).blob();
  return isRasterType(blob.type) ? new File([blob], `image.${blob.type.slice(6)}`, { type: blob.type }) : null;
}

/**
 * WebKitGTK hands over no files: a pasted image arrives as <img src="blob:…"> and a dropped file as a link
 * showing its file: URI. Takes such content over (returns true) and inserts the images once they are stored.
 */
export function claimImageContent(editor: Editor, html: string, options: ImageOptions): boolean {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  const text = body.textContent!.trim();
  const sources = Array.from(body.querySelectorAll('img'), (img) => img.getAttribute('src') ?? '');
  let pending: Promise<File | null>[];
  if (!text && sources.length && sources.every((s) => /^(blob:|data:image\/)/i.test(s))) {
    // Fetching starts now, while the temporary URL is certainly alive.
    pending = sources.map(fetchImage);
  } else {
    const uris = text.match(FILE_URI_RE) ?? [];
    if (!uris.length || text.replace(FILE_URI_RE, '').trim() || !uris.every((u) => IMAGE_NAME_RE.test(u))) return false;
    pending = uris.map(options.read);
  }
  void Promise.all(pending).then((files) => insertImageFiles(editor, files.filter((f) => f !== null), options));
  return true;
}

export function setupImages(editor: Editor, options: ImageOptions): void {
  // Registered before the editor's own handlers, which would insert a temporary blob: URL.
  const take = (e: Event, files: File[]) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    void insertImageFiles(editor, files, options);
  };
  editor.on('paste', (e) => {
    const files = imageFiles(e.clipboardData);
    if (files.length && isImageOnly(e.clipboardData!)) take(e, files);
  });
  // Moving an image inside the note may also carry it as a file; that must not create a second asset.
  let internal = false;
  editor.on('dragstart', () => { internal = true; });
  editor.on('dragend', () => { internal = false; });
  editor.on('drop', (e) => {
    if (internal) {
      internal = false;
      return;
    }
    const files = imageFiles(e.dataTransfer);
    if (!files.length) return;
    // Insert where the files were dropped, not at the old caret.
    const range = editor.getDoc().caretRangeFromPoint?.(e.clientX, e.clientY);
    if (range) editor.selection.setRng(range);
    take(e, files);
  });
}
