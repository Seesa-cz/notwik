// The HugeRTE UI skin (toolbar, menus, dialogs of the editor) as one <style> element, so it can follow the app theme without recreating editors.
// The note content keeps its own light styles (content_style); a theme for the content comes later.
import lightSkin from 'hugerte/skins/ui/oxide/skin.min.css?inline';
import darkSkin from 'hugerte/skins/ui/oxide-dark/skin.min.css?inline';

const ID = 'nw-editor-skin';

/** Shows the dark or the light skin; light is the default on first import. */
export function setEditorSkin(dark: boolean): void {
  let style = document.getElementById(ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = ID;
    document.head.append(style);
  }
  style.textContent = dark ? darkSkin : lightSkin;
  style.dataset.skin = dark ? 'dark' : 'light';
}

setEditorSkin(false);
