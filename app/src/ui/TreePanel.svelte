<!-- Tree of the DocRoot in the navigation panel: selection, keys, context menu and moving entries by drag & drop. -->
<script lang="ts">
  import { dirname, remapPath, type TreeNode } from '@notwik/core';
  import type { AppState } from '../app-state.svelte';
  import { entryLabel, folderLabel, type FileOps } from '../file-ops';
  import { t } from '../i18n';
  import Tree, { type TreeActions } from './Tree.svelte';

  let { app, fileOps, menu, open }: {
    app: AppState;
    fileOps: FileOps;
    /** Context menu of an entry; `node` null = empty space (the DocRoot). */
    menu: (node: TreeNode | null, x: number, y: number) => void;
    /** Opens a clicked note; `newTab` = Ctrl or middle click. */
    open: (path: string, newTab?: boolean) => void;
  } = $props();

  let springTimer: ReturnType<typeof setTimeout> | undefined;
  let springPath: string | null = null;
  /** Running drag of a tree entry; target null = a drop here would do nothing. */
  let drag = $state.raw<{ node: TreeNode; x: number; y: number; target: string | null; visible: boolean } | null>(null);

  /** A collapsed folder opens when the pointer rests on it. */
  function spring(node: TreeNode | null) {
    const path = node?.kind === 'dir' && !app.expanded.has(node.path) ? node.path : null;
    if (path === springPath) return;
    clearTimeout(springTimer);
    springPath = path;
    if (path) springTimer = setTimeout(() => app.expanded.add(path), 700);
  }

  function endDrag() {
    spring(null);
    drag = null;
  }

  /** The label and the highlight disappear while the pointer is outside the tree. */
  export function dragOutside() {
    if (!drag) return;
    spring(null);
    drag = { ...drag, target: null, visible: false };
  }

  const actions: TreeActions = {
    menu: (node, x, y) => menu(node, x, y),
    select(node, newTab) {
      app.selected = node;
      if (node.kind === 'dir') {
        if (!app.expanded.delete(node.path)) app.expanded.add(node.path);
      } else {
        open(node.path, newTab);
      }
    },
    dragStart(node) { drag = { node, x: 0, y: 0, target: null, visible: false }; },
    dragEnd: endDrag,
    dragOver(e, dir, node) {
      if (!drag) return;
      spring(node);
      const source = drag.node.path;
      const valid = dir !== dirname(source) && remapPath(dir, source, '\n') === dir;
      drag = { node: drag.node, x: e.clientX, y: e.clientY, target: valid ? dir : null, visible: true };
      // Without preventDefault the system shows the forbidden cursor and no drop happens.
      if (!valid) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    },
    drop(dir) {
      const node = drag?.node;
      const valid = drag?.target === dir;
      endDrag();
      if (node && valid) void fileOps.move(node, dir);
    },
  };

  /** Tooltip of an excluded entry (T142), shown once the pointer has rested on it for TIP_MS. */
  const TIP_MS = 1500;
  let tip = $state.raw<{ x: number; y: number } | null>(null);
  let tipTimer: ReturnType<typeof setTimeout> | undefined;

  function tipMove(e: PointerEvent) {
    clearTimeout(tipTimer);
    tip = null;
    if (drag || !(e.target as Element).closest?.('button.excluded')) return;
    const { clientX: x, clientY: y } = e;
    tipTimer = setTimeout(() => (tip = { x, y }), TIP_MS);
  }

  function tipHide() {
    clearTimeout(tipTimer);
    tip = null;
  }

  function treeKey(e: KeyboardEvent) {
    if (e.key === 'F2') void fileOps.rename();
    if (e.key === 'Delete') void fileOps.remove();
    if (!(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'c' && app.selected?.kind === 'note' && !app.selected.readOnly) fileOps.copied = app.selected.path;
    else if (key === 'v' && fileOps.copied) void fileOps.paste(app.targetDir());
    else return;
    e.preventDefault();
  }
</script>

<!-- Clicking empty space selects the DocRoot; dropping there moves an entry to it. -->
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
  class="tree"
  class:hidden={app.results !== null}
  onkeydown={treeKey}
  onclick={(e) => { if (e.target === e.currentTarget) app.selected = null; }}
  oncontextmenu={(e) => { e.preventDefault(); if (app.docRoot) menu(null, e.clientX, e.clientY); }}
  class:over={drag?.target === ''}
  ondragover={(e) => actions.dragOver(e, '', null)}
  ondrop={(e) => { e.preventDefault(); actions.drop(''); }}
  onpointermove={tipMove}
  onpointerleave={tipHide}
  onpointerdown={tipHide}
  onscroll={tipHide}
>
  <Tree nodes={app.tree} selected={app.selected?.path ?? null} openPath={app.openPath} expanded={app.expanded} dropTarget={drag?.target ?? null} excluded={app.semanticExclude} {actions} />
  {#if app.docRoot && app.tree.length === 0}<p class="hint">{t.emptyDocRoot}</p>{/if}
</div>
{#if tip}
  <div class="tip" role="tooltip" style:left="{tip.x + 12}px" style:top="{tip.y + 16}px">{t.semanticFolderOff}</div>
{/if}
{#if drag?.visible}
  <div class="drag-label" class:invalid={drag.target === null} style:left="{drag.x + 14}px" style:top="{drag.y + 14}px">
    {entryLabel(drag.node)}{#if drag.target !== null}&nbsp;→ {folderLabel(drag.target)}{:else}&nbsp;⃠{/if}
  </div>
{/if}

<style>
  .tree { flex: 1; overflow: auto; }
  .tree.hidden { display: none; }
  .tree.over { outline: 2px solid var(--nw-accent); outline-offset: -2px; }
  .hint { color: var(--nw-text-hint); padding: 0 12px; }
  .drag-label { position: fixed; z-index: 3000; pointer-events: none; padding: 2px 8px; border-radius: 4px; background: var(--nw-drag-background); color: var(--nw-drag-text); font-size: 13px; white-space: nowrap; }
  .tip { position: fixed; z-index: 3000; pointer-events: none; padding: 2px 8px; border: 1px solid var(--nw-border-strong); border-radius: 4px; background: var(--nw-background); box-shadow: 0 2px 8px var(--nw-shadow); font-size: 13px; white-space: nowrap; }
  .drag-label.invalid { background: var(--nw-drag-refused-background); }
</style>
