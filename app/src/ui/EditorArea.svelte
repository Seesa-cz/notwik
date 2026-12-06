<!-- Editor frames of all tabs, one or two shown; side by side with a divider and one toolbar across both (D27). -->
<script lang="ts">
  import type { AppState } from '../app-state.svelte';
  import { t } from '../i18n/cs';
  import type { Tab } from '../tab';

  let { app, mount }: {
    app: AppState;
    /** Svelte action that creates the editor of a tab inside its frame. */
    mount: (target: HTMLElement, tab: Tab) => void;
  } = $props();

  /** Share of the width taken by the left note, in percent. */
  let split = $state(50);
  let resizing = $state(false);
  let areaWidth = $state(0);
  let toolbarHeight = $state(0);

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
</script>

<!-- While two notes are shown, the toolbar of the focused editor stretches over both of them. -->
<div class="editor-area" class:split={app.sideId !== null} bind:clientWidth={areaWidth}
  style:--split="{split}%" style:--area="{areaWidth}px" style:--toolbar="{toolbarHeight}px" style:--right-start="{(areaWidth * split) / 100 + 3}px">
  <!-- Hidden editors stay in place: moving an editor frame in the page would reload it. -->
  {#each app.mounted as tab (tab.id)}
    <div class="editor" class:hidden={tab.id !== app.activeId && tab.id !== app.sideId} class:right={tab.id === app.sideId}
      class:focused={tab.id === app.currentId} use:mount={tab}></div>
  {/each}
  {#if app.sideId !== null}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="divider" class:resizing
      onpointerdown={(e) => { resizing = true; e.currentTarget.setPointerCapture(e.pointerId); }}
      onpointermove={dragDivider} onpointerup={() => (resizing = false)} onpointercancel={() => (resizing = false)}></div>
    <!-- Editor frames would swallow the pointer while the divider is being dragged. -->
    {#if resizing}<div class="shield"></div>{/if}
  {/if}
  {#if !app.openPath}<p class="hint placeholder">{app.docRoot ? t.noNote : t.noDocRoot}</p>{/if}
</div>

<style>
  .editor-area { flex: 1; position: relative; min-height: 0; }
  .editor { position: absolute; inset: 0; }
  .editor.hidden { visibility: hidden; }
  .split .editor { right: auto; width: calc(var(--split) - 3px); }
  .split .editor.right { left: var(--right-start); right: 0; width: auto; }
  .split .editor.focused { z-index: 2; }
  .split .editor :global(.tox-hugerte) { position: relative; overflow: visible !important; box-sizing: border-box; padding-top: var(--toolbar); }
  .split .editor :global(.tox-editor-container) { position: static !important; }
  .split .editor :global(.tox-editor-header) { display: none !important; }
  .split .editor.focused :global(.tox-editor-header) { display: block !important; position: absolute !important; top: 0; left: 0; width: var(--area); }
  .split .editor.right.focused :global(.tox-editor-header) { left: calc(-1 * var(--right-start) - 1px); }
  .split .editor :global(.tox-edit-area__iframe) { border-top: 2px solid transparent; }
  .split .editor.focused :global(.tox-edit-area__iframe) { border-top-color: var(--nw-accent); }
  .divider { position: absolute; top: var(--toolbar); bottom: 0; left: calc(var(--split) - 3px); width: 6px; z-index: 3; cursor: col-resize; background: var(--nw-border); touch-action: none; }
  .divider:hover, .divider.resizing { background: var(--nw-accent); }
  .shield { position: absolute; inset: 0; z-index: 2; cursor: col-resize; }
  .hint { color: var(--nw-text-hint); padding: 0 12px; }
  .placeholder { position: absolute; top: 0; left: 0; }
</style>
