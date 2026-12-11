// Editor side of links: insert-link toolbar button and following a link with Ctrl+click or Alt+Enter.
import type { Editor } from 'hugerte';

export interface LinkOptions {
  insertLabel: string;
  insert: () => void;
  follow: (href: string) => void;
}

export function setupLinks(editor: Editor, options: LinkOptions): void {
  editor.ui.registry.addButton('notelink', { icon: 'new-document', tooltip: options.insertLabel, onAction: options.insert });

  const hrefAt = (node: Node | null): string | null => {
    // Nodes of the editor iframe are not instances of this window's classes.
    const element = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
    const anchor = element?.closest('a');
    return anchor?.getAttribute('href') ?? anchor?.getAttribute('xlink:href') ?? null;
  };
  // The link plugin opens links in a new window by itself; these handlers are registered before it and stop it.
  const take = (e: { preventDefault(): void; stopImmediatePropagation(): void }) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  // A plain click places the caret; the webview must never navigate away from the app.
  editor.on('click', (e) => {
    const href = hrefAt(e.target as Node);
    if (href === null) return;
    if (!e.ctrlKey && !e.metaKey) return e.preventDefault();
    take(e);
    options.follow(href);
  });
  // In read-only mode (Markdown, T145) HugeRTE keeps clicks from its handlers and would open links itself; a capture listener comes first.
  editor.on('init', () => {
    editor.getDoc().addEventListener('click', (e) => {
      if (!editor.mode.isReadOnly()) return;
      const href = hrefAt(e.target as Node);
      if (href === null) return;
      take(e);
      if (e.ctrlKey || e.metaKey) options.follow(href);
    }, true);
  });
  editor.on('keydown', (e) => {
    if (e.key !== 'Enter' || !e.altKey) return;
    const href = hrefAt(editor.selection.getNode());
    if (href === null) return;
    take(e);
    options.follow(href);
  });
}

/** Links the selection to `href`; with nothing selected inserts `text` as the link. */
export function insertLink(editor: Editor, href: string, text: string): void {
  editor.focus();
  if (editor.selection.isCollapsed()) {
    editor.insertContent(`<a href="${editor.dom.encode(href)}">${editor.dom.encode(text)}</a>`);
  } else {
    editor.execCommand('mceInsertLink', false, { href });
  }
}
