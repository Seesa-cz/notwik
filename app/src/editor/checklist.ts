// Checklist support: toolbar button producing <li><input type="checkbox">, continuation on Enter, saved checked state.
import type { Editor } from 'hugerte';

const checkboxOf = (li: Element): HTMLInputElement | null => {
  let node = li.firstChild;
  while (node && node.nodeType === Node.TEXT_NODE && !node.textContent!.trim()) node = node.nextSibling;
  return node?.nodeName === 'INPUT' && (node as HTMLInputElement).type === 'checkbox' ? (node as HTMLInputElement) : null;
};

function addCheckbox(editor: Editor, li: Element): void {
  const box = editor.getDoc().createElement('input');
  box.type = 'checkbox';
  li.prepend(box, editor.getDoc().createTextNode(' '));
}

function removeCheckbox(box: HTMLInputElement): void {
  const next = box.nextSibling;
  if (next?.nodeType === Node.TEXT_NODE) next.textContent = next.textContent!.replace(/^[  ]/, '');
  box.remove();
}

const selectedItems = (editor: Editor): Element[] =>
  editor.selection.getSelectedBlocks().map((b) => b.closest('li')).filter((li): li is HTMLLIElement => !!li);

/** Turns the selection into a checklist, or removes the checkboxes when every item already has one. */
export function toggleChecklist(editor: Editor): void {
  editor.undoManager.transact(() => {
    let items = selectedItems(editor);
    if (items.length && items.every((li) => checkboxOf(li))) {
      items.forEach((li) => removeCheckbox(checkboxOf(li)!));
      return;
    }
    if (!items.length) {
      editor.execCommand('InsertUnorderedList');
      items = selectedItems(editor);
    }
    // The caret must stay behind the new checkbox, so it is restored around the insertion.
    const bookmark = editor.selection.getBookmark(2, true);
    for (const li of new Set(items)) {
      if (!checkboxOf(li)) addCheckbox(editor, li);
    }
    editor.selection.moveToBookmark(bookmark);
    const rng = editor.selection.getRng();
    const li = items[0];
    if (rng.collapsed && li && !li.textContent!.trim()) editor.selection.setCursorLocation(li.childNodes[1] as Text, 1);
  });
}

export function setupChecklist(editor: Editor, label: string): void {
  editor.ui.registry.addButton('checklist', { icon: 'checklist', tooltip: label, onAction: () => toggleChecklist(editor) });

  // Clicking only changes the property; the attribute is what gets saved.
  editor.on('click', (e) => {
    const box = e.target as HTMLInputElement;
    if (box.nodeName !== 'INPUT' || box.type !== 'checkbox') return;
    editor.undoManager.transact(() => box.toggleAttribute('checked', box.checked));
  });

  // Enter in a checklist item starts the next one with an unchecked box.
  editor.on('NewBlock', (e) => {
    const li = e.newBlock;
    if (li?.nodeName !== 'LI' || checkboxOf(li)) return;
    const previous = li.previousElementSibling;
    if (previous && checkboxOf(previous)) {
      addCheckbox(editor, li);
      editor.selection.setCursorLocation(li.childNodes[1] as Text, 1);
    }
  });
}
