<!-- Recursive folder/note list with selection and drag & drop. -->
<script lang="ts">
  import { containingFolder, dirname, noteStem, type TreeNode } from '@notwik/core';
  import { t } from '../i18n';
  import Tree from './Tree.svelte';

  export interface TreeActions {
    /** `newTab` = Ctrl or middle click. */
    select(node: TreeNode, newTab?: boolean): void;
    dragStart(node: TreeNode): void;
    dragEnd(): void;
    /** Pointer over `node` while dragging; `targetDir` is the folder a drop would move into ('' = DocRoot). */
    dragOver(e: DragEvent, targetDir: string, node: TreeNode | null): void;
    drop(targetDir: string): void;
    menu(node: TreeNode, x: number, y: number): void;
  }

  let { nodes, depth = 0, lines = [], selected, openPath, expanded, dropTarget, excluded, parentExcluded = false, actions }: {
    nodes: TreeNode[];
    depth?: number;
    /** Guide columns of the ancestors below the top level (T148): true = that ancestor has a sibling below, so its line goes on. */
    lines?: boolean[];
    selected: string | null;
    openPath: string | null;
    expanded: ReadonlySet<string>;
    /** Folder highlighted as the target of the running drag. */
    dropTarget: string | null;
    /** Folders left out of the semantic search (T141): they and everything in them are shown in the theme's `tree-excluded` color. */
    excluded: readonly string[];
    parentExcluded?: boolean;
    actions: TreeActions;
  } = $props();

  const label = (node: TreeNode) => (node.kind === 'note' ? noteStem(node.path) : node.name);
  /** Left edge of guide column `col`: the arrow column of the folder one level up. */
  const INDENT = 14;
  const colLeft = (col: number) => `${8 + col * INDENT}px`;
</script>

<ul role={depth === 0 ? 'tree' : 'group'}>
  {#each nodes as node, i (node.path)}
    {@const last = i === nodes.length - 1}
    {@const target = node.kind === 'dir' ? node.path : dirname(node.path)}
    {@const nodeExcluded = parentExcluded || (excluded.length > 0 && containingFolder(node.path, excluded) !== null)}
    <li role="treeitem" aria-selected={selected === node.path} aria-expanded={node.kind === 'dir' ? expanded.has(node.path) : undefined}>
      <button
        type="button"
        class:selected={selected === node.path}
        class:open={openPath === node.path}
        class:over={node.kind === 'dir' && dropTarget === node.path}
        class:excluded={nodeExcluded}
        style:padding-left="{8 + depth * INDENT}px"
        data-path={node.path}
        draggable={!node.readOnly}
        oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); actions.menu(node, e.clientX, e.clientY); }}
        onclick={(e) => actions.select(node, e.ctrlKey || e.metaKey)}
        onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
        onauxclick={(e) => { if (e.button === 1 && node.kind === 'note') actions.select(node, true); }}
        ondragstart={(e) => {
          e.dataTransfer?.setData('text/plain', node.path);
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
          actions.dragStart(node);
        }}
        ondragend={() => actions.dragEnd()}
        ondragover={(e) => { e.stopPropagation(); actions.dragOver(e, target, node); }}
        ondrop={(e) => { e.preventDefault(); e.stopPropagation(); actions.drop(target); }}
      >
        {#each lines as on, col (col)}{#if on}<span class="guide pipe" style:left={colLeft(col)} aria-hidden="true"></span>{/if}{/each}
        {#if depth > 0}<span class="guide {last ? 'elbow' : 'tee'}" class:leaf={node.kind === 'note'} style:left={colLeft(depth - 1)} aria-hidden="true"></span>{/if}
        <span class="icon">{node.kind === 'dir' ? (expanded.has(node.path) ? '▾' : '▸') : ''}</span>{label(node)}{#if node.readOnly}<span class="badge" title={t.markdownBadge} aria-hidden="true">MD</span>{/if}
      </button>
      {#if node.kind === 'dir' && expanded.has(node.path)}
        <Tree nodes={node.children} depth={depth + 1} lines={depth === 0 ? [] : [...lines, !last]} {selected} {openPath} {expanded} {dropTarget} {excluded} parentExcluded={nodeExcluded} {actions} />
      {/if}
    </li>
  {/each}
</ul>

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  button {
    position: relative; display: block; width: 100%; padding: 3px 8px; border: 0; background: none; text-align: left; cursor: pointer;
    font: inherit; color: inherit; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  button:hover { background: var(--nw-muted-background); }
  button.open { font-weight: 600; }
  button.excluded { color: var(--nw-tree-excluded); }
  button.excluded:hover { color: var(--nw-text); }
  button.selected { background: var(--nw-hover); }
  button.over { outline: 2px solid var(--nw-accent); outline-offset: -2px; background: var(--nw-selected); }
  .icon { display: inline-block; width: 14px; }
  /* Guide lines (T148): │ through the row, ├ = │ with ─ to the entry, └ = │ down to the middle with ─. Centered under the arrow. */
  .guide { position: absolute; top: 0; bottom: 0; width: 14px; pointer-events: none; }
  .guide::before, .guide::after { content: ''; position: absolute; left: 4px; border-color: var(--nw-tree-line); border-style: solid; border-width: 0; }
  .guide::before { top: 0; bottom: 0; border-left-width: 1px; }
  .guide.elbow::before { bottom: 50%; }
  .guide.tee::after, .guide.elbow::after { top: 50%; width: 8px; border-top-width: 1px; }
  /* A note has no arrow: the ─ runs on to its name. */
  .guide.leaf::after { width: 20px; }
  .badge { margin-left: 6px; padding: 0 3px; border: 1px solid var(--nw-border); border-radius: 3px; font-size: 9px; vertical-align: 2px; color: var(--nw-text-hint); }
</style>
