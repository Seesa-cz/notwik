<!-- Recursive folder/note list with selection and drag & drop. -->
<script lang="ts">
  import type { TreeNode } from '@notwik/core';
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

  let { nodes, depth = 0, selected, openPath, expanded, dropTarget, actions }: {
    nodes: TreeNode[];
    depth?: number;
    selected: string | null;
    openPath: string | null;
    expanded: ReadonlySet<string>;
    /** Folder highlighted as the target of the running drag. */
    dropTarget: string | null;
    actions: TreeActions;
  } = $props();

  const label = (node: TreeNode) => (node.kind === 'note' ? node.name.replace(/\.html?$/i, '') : node.name);
  const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0));
</script>

<ul role={depth === 0 ? 'tree' : 'group'}>
  {#each nodes as node (node.path)}
    {@const target = node.kind === 'dir' ? node.path : parentOf(node.path)}
    <li role="treeitem" aria-selected={selected === node.path} aria-expanded={node.kind === 'dir' ? expanded.has(node.path) : undefined}>
      <button
        type="button"
        class:selected={selected === node.path}
        class:open={openPath === node.path}
        class:over={node.kind === 'dir' && dropTarget === node.path}
        style:padding-left="{8 + depth * 14}px"
        data-path={node.path}
        draggable="true"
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
        <span class="icon">{node.kind === 'dir' ? (expanded.has(node.path) ? '▾' : '▸') : ''}</span>{label(node)}
      </button>
      {#if node.kind === 'dir' && expanded.has(node.path)}
        <Tree nodes={node.children} depth={depth + 1} {selected} {openPath} {expanded} {dropTarget} {actions} />
      {/if}
    </li>
  {/each}
</ul>

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  button {
    display: block; width: 100%; padding: 3px 8px; border: 0; background: none; text-align: left; cursor: pointer;
    font: inherit; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  button:hover { background: #eef1f4; }
  button.open { font-weight: 600; }
  button.selected { background: #dbe7f5; }
  button.over { outline: 2px solid #3b7dd8; outline-offset: -2px; background: #cfe0f7; }
  .icon { display: inline-block; width: 14px; }
</style>
