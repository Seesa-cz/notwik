// DocRoot tree shown in the UI: folders, notes and Markdown notes only, built from a flat Storage listing.
import { ASSETS_SUFFIX, isDocumentPath, isMarkdownPath } from './paths';
import type { StorageEntry } from './storage';

export interface TreeNode {
  name: string;
  /** DocRoot-relative path. */
  path: string;
  kind: 'dir' | 'note';
  children: TreeNode[];
  /** A Markdown note: shown, not edited, renamed, moved or deleted by the app (T145). */
  readOnly?: true;
}

/** Dot files and '<note>.assets' folders are managed by the app and not shown. */
export function isHiddenName(name: string, kind: 'file' | 'dir'): boolean {
  return name.startsWith('.') || (kind === 'dir' && name.toLowerCase().endsWith(ASSETS_SUFFIX));
}

/** Folders first, then notes, each sorted by name. */
export function buildTree(entries: StorageEntry[], locale = 'cs'): TreeNode[] {
  const roots: TreeNode[] = [];
  const dirs = new Map<string, TreeNode>();
  // Parents sort before their children, so a missing parent means it is hidden.
  for (const e of [...entries].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    const slash = e.path.lastIndexOf('/');
    const name = e.path.slice(slash + 1);
    if (isHiddenName(name, e.kind) || (e.kind === 'file' && !isDocumentPath(name))) continue;
    const siblings = slash < 0 ? roots : dirs.get(e.path.slice(0, slash))?.children;
    if (!siblings) continue;
    const node: TreeNode = { name, path: e.path, kind: e.kind === 'dir' ? 'dir' : 'note', children: [], ...(e.kind === 'file' && isMarkdownPath(name) ? { readOnly: true as const } : {}) };
    siblings.push(node);
    if (node.kind === 'dir') dirs.set(e.path, node);
  }
  const collator = new Intl.Collator(locale, { numeric: true });
  const sort = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => (a.kind === b.kind ? collator.compare(a.name, b.name) : a.kind === 'dir' ? -1 : 1));
    nodes.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}
