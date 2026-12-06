<!-- Tabs of the open notes: click activates, the cross or the middle button closes, dragging reorders. -->
<script lang="ts">
  import { t } from '../i18n/cs';
  import type { TabView } from './types';

  let { tabs, active, side, current, activate, close, reorder, menu }: {
    tabs: TabView[];
    /** Shown on the left (or alone) and on the right; `current` is the focused one of the two. */
    active: number | null;
    side: number | null;
    current: number | null;
    menu: (id: number, x: number, y: number) => void;
    activate: (id: number) => void;
    close: (id: number) => void;
    /** Moves the tab `id` in front of the tab at `index`; the length of the list means the end. */
    reorder: (id: number, index: number) => void;
  } = $props();

  let dragged = $state<number | null>(null);
  /** Position of the insertion line while dragging. */
  let insertAt = $state<number | null>(null);

  let strip = $state<HTMLElement>();
  let overflowing = $state(false);

  // WebKitGTK does not add the height of an `auto` scrollbar to the strip when the tabs stop fitting, so a
  // classic scrollbar covered half of them until the next relayout. The strip switches to `scroll` instead.
  const measure = () => { if (strip) overflowing = strip.scrollWidth > strip.clientWidth; };
  $effect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(strip!);
    return () => observer.disconnect();
  });
  // Opening, closing or renaming a tab changes the width of the content, not of the strip.
  $effect(() => {
    void [tabs, side, current];
    measure();
  });

  function over(e: DragEvent, index: number) {
    if (dragged === null) return;
    e.preventDefault();
    e.stopPropagation();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    insertAt = e.clientX < box.left + box.width / 2 ? index : index + 1;
  }

  function end() {
    dragged = null;
    insertAt = null;
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (dragged !== null && insertAt !== null) reorder(dragged, insertAt);
    end();
  }
</script>

<!-- The strip itself takes drops behind the last tab. -->
<div bind:this={strip} class="tabs" class:overflowing role="tablist" tabindex="-1" aria-label={t.openNotes}
  ondragover={(e) => { if (dragged !== null) { e.preventDefault(); insertAt = tabs.length; } }} ondrop={drop}>
  {#each tabs as tab, index (tab.id)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="tab" class:dirty={tab.dirty} class:active={tab.id === current} class:shown={tab.id === active || tab.id === side} class:conflict={tab.conflict}
      oncontextmenu={(e) => { e.preventDefault(); menu(tab.id, e.clientX, e.clientY); }}
      class:before={insertAt === index} class:after={insertAt === tabs.length && index === tabs.length - 1}
      draggable="true"
      ondragstart={(e) => { e.dataTransfer?.setData('text/plain', tab.path); dragged = tab.id; }}
      ondragend={end} ondragover={(e) => over(e, index)} ondrop={drop}>
      <button type="button" role="tab" class="name" aria-selected={tab.id === current} title={tab.path}
        onclick={() => activate(tab.id)}
        onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
        onauxclick={(e) => { if (e.button === 1) close(tab.id); }}>
        {#if tab.conflict}<span aria-label={t.inConflict}>⚠</span>{/if}
        {#if tab.id === side}<span aria-label={t.shownRight}>◨</span>{/if}
        <span class="title">{tab.title}</span>
        {#if tab.dirty}<span class="hidden">{t.unsaved}</span>{/if}
      </button>
      <button type="button" class="close" aria-label={t.closeTab(tab.title)} onclick={() => close(tab.id)}>×</button>
    </div>
  {/each}
</div>

<style>
  .tabs { display: flex; overflow: hidden; flex-shrink: 0; gap: 2px; padding: 4px 8px 0; border-bottom: 1px solid var(--nw-border); background: var(--nw-panel-background); }
  .tabs.overflowing { overflow-x: scroll; }
  .tab { display: flex; align-items: center; flex-shrink: 0; max-width: 220px; border: 1px solid var(--nw-border); border-bottom: 0; border-radius: 6px 6px 0 0; background: var(--nw-tab-background); font-size: 13px; }
  .tab.shown { background: var(--nw-background); }
  .tab.active { background: var(--nw-background); font-weight: 600; }
  .tab.before { box-shadow: -3px 0 0 var(--nw-accent); }
  .tab.after { box-shadow: 3px 0 0 var(--nw-accent); }
  .tab.conflict { background: var(--nw-warning-background); }
  button { border: 0; background: none; font: inherit; cursor: pointer; }
  .name { display: flex; gap: 4px; align-items: center; min-width: 0; padding: 4px 4px 4px 10px; }
  .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-bottom: 2px solid transparent; }
  .dirty .title { border-bottom-color: var(--nw-conflict); }
  /* Read by screen readers instead of the red line. */
  .hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .close { padding: 2px 8px; color: var(--nw-text-soft); }
</style>
