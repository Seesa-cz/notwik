// The HugeRTE UI skin (toolbar, menus, dialogs of the editor) as one <style> element, so it can follow the app theme without recreating editors.
// Only the active skin (light `oxide` or dark `oxide-dark`) is loaded on demand (T184). The note content follows the theme through content-theme.ts.

const ID = 'nw-editor-skin';
let wantedDark = false;
let loadedDark: boolean | null = null;
let pending: Promise<void> = Promise.resolve();
let seq = 0;

function styleEl(): HTMLStyleElement {
  let style = document.getElementById(ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = ID;
    document.head.append(style);
  }
  return style;
}

/**
 * Switches the editor UI skin (`oxide` vs `oxide-dark`).
 * When `load` is false (initial module bootstrap before `startTheme` reads the saved theme), records the preference without fetching CSS yet.
 */
export function setEditorSkin(dark: boolean, load = true): Promise<void> {
  wantedDark = dark;
  const style = styleEl();
  style.dataset.skin = dark ? 'dark' : 'light';
  if (!load && loadedDark === null) return pending;
  if (loadedDark === dark) return pending;
  const token = ++seq;
  pending = (dark
    ? import('hugerte/skins/ui/oxide-dark/skin.min.css?inline')
    : import('hugerte/skins/ui/oxide/skin.min.css?inline')
  ).then(({ default: css }) => {
    if (token !== seq) return;
    const el = styleEl();
    el.textContent = css;
    el.dataset.skin = dark ? 'dark' : 'light';
    loadedDark = dark;
  });
  return pending;
}

/** Ensures the currently chosen editor skin CSS is loaded before an editor mounts. */
export function ensureEditorSkin(): Promise<void> {
  return loadedDark === wantedDark ? pending : setEditorSkin(wantedDark, true);
}
