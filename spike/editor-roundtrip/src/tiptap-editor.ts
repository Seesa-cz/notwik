// Candidate A: TipTap / ProseMirror with custom nodes for inline SVG and protected (unknown) HTML blocks.
import { Editor, Extension, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Image from '@tiptap/extension-image';
import { initialBody, register } from './harness';
import { sanitizeBody } from './sanitize';

const PRESERVED_ATTRS = ['id', 'class', 'style', 'lang', 'dir', 'title'];
const PROTECTED_TAGS = new Set([
  'div', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'figure', 'details', 'dl', 'style', 'main',
]);

function rawToDom(html: string): globalThis.Node {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content.firstElementChild ?? document.createTextNode('');
}

/** Keeps id/class/style/... on block nodes that TipTap would otherwise drop. */
const PreserveAttrs = Extension.create({
  name: 'preserveAttrs',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'codeBlock',
        'horizontalRule', 'tableRow', 'tableCell', 'tableHeader', 'image', 'taskList', 'taskItem'],
      attributes: Object.fromEntries(PRESERVED_ATTRS.map((name) => [name, {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute(name),
        renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [name]: attrs[name] } : {}),
      }])),
    }];
  },
});

/** Inline SVG as an atom: raw markup stored verbatim, not editable as text. */
const InlineSvg = Node.create({
  name: 'inlineSvg',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return { raw: { default: '', parseHTML: (el) => el.outerHTML, renderHTML: () => ({}) } };
  },
  parseHTML() {
    return [{ tag: 'svg', priority: 1000 }];
  },
  renderHTML({ node }) {
    return rawToDom(node.attrs.raw as string) as HTMLElement;
  },
});

/** Unknown block-level HTML (div, details, style, custom elements, ...) kept verbatim as one atom. */
const ProtectedBlock = Node.create({
  name: 'protectedBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return { raw: { default: '', parseHTML: (el) => el.outerHTML, renderHTML: () => ({}) } };
  },
  parseHTML() {
    return [{
      tag: '*',
      priority: 1000,
      getAttrs: (el) => {
        const tag = (el as HTMLElement).localName;
        return PROTECTED_TAGS.has(tag) || tag.includes('-') ? null : false;
      },
    }];
  },
  renderHTML({ node }) {
    return rawToDom(node.attrs.raw as string) as HTMLElement;
  },
});

/** Accept plain `<li><input type=checkbox>` checklists in addition to TipTap's data-type format. */
const PlainTaskList = TaskList.extend({
  parseHTML() {
    return [
      ...(this.parent?.() ?? []),
      {
        tag: 'ul',
        priority: 60,
        getAttrs: (el) => {
          const items = Array.from((el as HTMLElement).children);
          return items.length > 0 && items.every((li) => li.querySelector(':scope > input[type=checkbox]')) ? null : false;
        },
      },
    ];
  },
});
const PlainTaskItem = TaskItem.extend({
  parseHTML() {
    return [
      ...(this.parent?.() ?? []),
      {
        tag: 'li',
        priority: 60,
        getAttrs: (el) => {
          const box = (el as HTMLElement).querySelector(':scope > input[type=checkbox]');
          return box ? { checked: box.hasAttribute('checked') } : false;
        },
      },
    ];
  },
}).configure({ nested: true });

const editor = new Editor({
  element: document.querySelector<HTMLElement>('#editor')!,
  extensions: [
    StarterKit.configure({ link: { openOnClick: false, autolink: false, HTMLAttributes: { target: null, rel: null } } }),
    TableKit.configure({ table: { resizable: false } }),
    TextStyleKit,
    PlainTaskList,
    PlainTaskItem,
    Image.configure({ inline: true }),
    PreserveAttrs,
    InlineSvg,
    ProtectedBlock,
  ],
  content: initialBody(),
  editorProps: {
    transformPastedHTML: (html) => sanitizeBody(html),
  },
});

register({
  name: 'tiptap',
  getBody: () => editor.getHTML(),
  setBody: (html) => { editor.commands.setContent(sanitizeBody(html)); },
  selectText: (text) => {
    let found: { from: number; to: number } | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (found || !node.isText || !node.text) return !found;
      const idx = node.text.indexOf(text);
      if (idx >= 0) found = { from: pos + idx, to: pos + idx + text.length };
      return false;
    });
    if (!found) throw new Error(`text not found: ${text}`);
    editor.chain().focus().setTextSelection(found).run();
  },
  paste: (html) => { editor.commands.focus('end'); editor.view.pasteHTML(html); },
});
