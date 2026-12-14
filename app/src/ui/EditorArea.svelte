<!-- Editor frames of all tabs, one or two shown; side by side with pane headers, divider and one shared toolbar (D27). -->
<script lang="ts">
  import { noteStem } from '@notwik/core';
  import Compass from '@lucide/svelte/icons/compass';
  import FilePlus from '@lucide/svelte/icons/file-plus';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Lock from '@lucide/svelte/icons/lock';
  import Search from '@lucide/svelte/icons/search';
  import Unlock from '@lucide/svelte/icons/unlock';
  import X from '@lucide/svelte/icons/x';
  import type { AppState } from '../app-state.svelte';
  import { t } from '../i18n';
  import { WEB } from '../platform';
  import type { Tab } from '../tab';

  let {
    app,
    mount,
    onNewNote,
    onQuickOpen,
    onFocusSearch,
    onChooseDocRoot,
    onCloseSide,
    onOpenRightById,
  }: {
    app: AppState;
    /** Svelte action that creates the editor of a tab inside its frame. */
    mount: (target: HTMLElement, tab: Tab) => void;
    onNewNote: () => void;
    onQuickOpen: () => void;
    onFocusSearch: () => void;
    onChooseDocRoot: () => void;
    onCloseSide: () => void;
    onOpenRightById: (id: number) => void;
  } = $props();

  /** Share of the width taken by the left note, in percent. */
  let split = $state(50);
  let resizing = $state(false);
  let areaWidth = $state(0);
  let toolbarHeight = $state(0);
  let dropRight = $state(false);

  const leftTab = $derived(app.tabById(app.activeId));
  const rightTab = $derived(app.tabById(app.sideId));

  function dragDivider(e: PointerEvent) {
    if (!resizing) return;
    const box = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    split = Math.min(80, Math.max(20, ((e.clientX - box.left) / box.width) * 100));
  }

  /** Keeps the height reserved for the shared toolbar equal to the height of the focused editor's one. */
  $effect(() => {
    const id = app.currentId;
    if (app.sideId === null || id === null) return;
    const tab = app.tabById(id);
    let observer: ResizeObserver | null = null;
    let live = true;
    void tab?.ready.then(() => {
      const header = tab.editor!.getContainer().querySelector<HTMLElement>('.tox-editor-header');
      if (!live || !header) return;
      observer = new ResizeObserver(() => { if (header.offsetHeight) toolbarHeight = header.offsetHeight; });
      observer.observe(header);
    });
    return () => { live = false; observer?.disconnect(); };
  });

  function onDragOver(e: DragEvent) {
    if (app.tabs.length < 2 || !e.dataTransfer?.types.includes('application/x-notwik-tab')) return;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const inRight = e.clientX > box.left + box.width / 2;
    dropRight = inRight;
    if (inRight) e.preventDefault();
  }

  function onDrop(e: DragEvent) {
    dropRight = false;
    const raw = e.dataTransfer?.getData('application/x-notwik-tab');
    if (!raw) return;
    const id = Number(raw);
    if (!Number.isNaN(id)) {
      e.preventDefault();
      onOpenRightById(id);
    }
  }
</script>

<!-- While two notes are shown, the toolbar of the focused editor stretches over both of them. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="editor-area" class:split={app.sideId !== null} bind:clientWidth={areaWidth}
  style:--split="{split}%" style:--area="{areaWidth}px" style:--toolbar="{toolbarHeight}px" style:--right-start="{(areaWidth * split) / 100 + 3}px"
  ondragover={onDragOver} ondragleave={() => (dropRight = false)} ondrop={onDrop}>

  {#if app.sideId !== null && leftTab && rightTab}
    <div class="pane-head left" class:focused={leftTab.id === app.currentId} style:top="{toolbarHeight}px" style:width="calc({split}% - 3px)">
      <span class="pane-title">{noteStem(leftTab.session.path ?? '')}</span>
      {#if leftTab.session.dirty}<span class="pane-dirty" aria-hidden="true"></span>{/if}
    </div>
    <div class="pane-head right" class:focused={rightTab.id === app.currentId} style:top="{toolbarHeight}px" style:left="var(--right-start)">
      <span class="pane-title">{noteStem(rightTab.session.path ?? '')}</span>
      {#if rightTab.session.dirty}<span class="pane-dirty" aria-hidden="true"></span>{/if}
      <span class="pane-actions">
        <button type="button" class="nw-btn-ghost pane-btn" aria-pressed={app.locked} class:on={app.locked} onclick={app.toggleLock} title={t.lockScroll}>
          {#if app.locked}<Lock size={13} />{:else}<Unlock size={13} />{/if}
          <span>{t.lockScroll}</span>
        </button>
        <button type="button" class="nw-btn-icon pane-close" aria-label={t.closeSide} title={t.closeSide} onclick={onCloseSide}>
          <X size={14} />
        </button>
      </span>
    </div>
  {/if}

  <!-- Hidden editors stay in place: moving an editor frame in the page would reload it. -->
  {#each app.mounted as tab (tab.id)}
    <div class="editor" class:hidden={tab.id !== app.activeId && tab.id !== app.sideId} class:right={tab.id === app.sideId}
      class:focused={tab.id === app.currentId} use:mount={tab}></div>
  {/each}

  {#if app.sideId !== null}
    <div class="divider" class:resizing
      onpointerdown={(e) => { resizing = true; e.currentTarget.setPointerCapture(e.pointerId); }}
      onpointermove={dragDivider} onpointerup={() => (resizing = false)} onpointercancel={() => (resizing = false)}></div>
    <!-- Editor frames would swallow the pointer while the divider is being dragged. -->
    {#if resizing}<div class="shield"></div>{/if}
  {/if}

  {#if dropRight}
    <div class="drop-right"><span>{t.dragToSplit}</span></div>
  {/if}

  {#if !app.openPath}
    <div class="empty-state">
      <div class="empty-card">
        <h2>{app.docRoot ? (app.docRoot.split(/[\\/]/).filter(Boolean).pop() || 'notwik') : 'notwik'}</h2>
        <p class="hint">{app.docRoot ? t.noNote : t.noDocRoot}</p>
        <div class="empty-actions">
          {#if !app.docRoot && !WEB}
            <button type="button" class="nw-btn nw-btn-primary" onclick={onChooseDocRoot}>
              <FolderOpen size={15} />
              <span>{t.chooseDocRoot}</span>
            </button>
          {:else if app.docRoot}
            <button type="button" class="nw-btn nw-btn-primary" onclick={onNewNote}>
              <FilePlus size={15} />
              <span>{t.newNote}</span>
            </button>
            <button type="button" class="nw-btn" onclick={onQuickOpen}>
              <Compass size={15} />
              <span>{t.quickOpen}</span>
            </button>
            <button type="button" class="nw-btn" onclick={onFocusSearch}>
              <Search size={15} />
              <span>{t.search}</span>
            </button>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .editor-area { flex: 1; position: relative; min-height: 0; background: var(--nw-background); }
  .editor { position: absolute; inset: 0; }
  .editor.hidden { visibility: hidden; }
  .split .editor { right: auto; width: calc(var(--split) - 3px); }
  .split .editor.right { left: var(--right-start); right: 0; width: auto; }
  .split .editor.focused { z-index: 2; }
  .split .editor :global(.tox-hugerte) { position: relative; overflow: visible !important; box-sizing: border-box; padding-top: calc(var(--toolbar) + 28px); }
  .split .editor :global(.tox-editor-container) { position: static !important; }
  .split .editor :global(.tox-editor-header) { display: none !important; }
  .split .editor.focused :global(.tox-editor-header) { display: block !important; position: absolute !important; top: 0; left: 0; width: var(--area); }
  .split .editor.right.focused :global(.tox-editor-header) { left: calc(-1 * var(--right-start) - 1px); }
  .split .editor :global(.tox-edit-area__iframe) { border-top: 2px solid transparent; }
  .split .editor.focused :global(.tox-edit-area__iframe) { border-top-color: var(--nw-accent); }

  .pane-head {
    position: absolute; left: 0; right: 0; height: 28px; z-index: 3; box-sizing: border-box;
    display: flex; align-items: center; gap: 6px; padding: 0 8px;
    background: var(--nw-panel-background); border-bottom: 1px solid var(--nw-border);
    font-size: 12.5px; color: var(--nw-text-muted);
  }
  .pane-head.focused { color: var(--nw-text); font-weight: 600; }
  .pane-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pane-dirty { width: 6px; height: 6px; border-radius: 50%; background: var(--nw-conflict); flex-shrink: 0; }
  .pane-actions { margin-left: auto; display: flex; align-items: center; gap: 4px; }
  .pane-btn { padding: 2px 6px; font-size: 12px; }
  .pane-close { width: 22px; height: 22px; }

  .divider { position: absolute; top: var(--toolbar); bottom: 0; left: calc(var(--split) - 3px); width: 6px; z-index: 3; cursor: col-resize; background: var(--nw-border); touch-action: none; transition: background 0.12s; }
  .divider:hover, .divider.resizing { background: var(--nw-accent); }
  .shield { position: absolute; inset: 0; z-index: 2; cursor: col-resize; }

  .drop-right {
    position: absolute; top: 0; right: 0; bottom: 0; left: 50%; z-index: 10;
    display: flex; align-items: center; justify-content: center;
    background: color-mix(in srgb, var(--nw-accent) 14%, transparent);
    border: 2px dashed var(--nw-accent); pointer-events: none;
    font-weight: 600; color: var(--nw-text);
  }

  .empty-state {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    padding: 24px; background: var(--nw-background);
  }
  .empty-card {
    max-width: 440px; width: 100%; padding: 28px; text-align: center;
    border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg);
    background: var(--nw-panel-background);
  }
  .empty-card h2 { margin: 0 0 8px; font-size: 18px; }
  .hint { margin: 0 0 18px; color: var(--nw-text-muted); }
  .empty-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
</style>
