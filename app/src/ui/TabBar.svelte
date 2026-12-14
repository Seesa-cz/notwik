<!-- Tabs of the open notes + new note button and view controls (scroll lock, split view, inspector). -->
<script lang="ts">
  import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
  import Columns2 from '@lucide/svelte/icons/columns-2';
  import Lock from '@lucide/svelte/icons/lock';
  import PanelRight from '@lucide/svelte/icons/panel-right';
  import Plus from '@lucide/svelte/icons/plus';
  import X from '@lucide/svelte/icons/x';
  import { t } from '../i18n';
  import type { TabView } from './types';

  let {
    tabs,
    active,
    side,
    current,
    hasDocRoot,
    inspectorOpen,
    locked,
    hasBrokenLinks = false,
    activate,
    close,
    reorder,
    menu,
    onNewNote,
    onToggleSplit,
    onToggleLock,
    onToggleInspector,
  }: {
    tabs: TabView[];
    /** Shown on the left (or alone) and on the right; `current` is the focused one of the two. */
    active: number | null;
    side: number | null;
    current: number | null;
    hasDocRoot: boolean;
    inspectorOpen: boolean;
    /** Both panes of the split view scroll together (T160). */
    locked: boolean;
    hasBrokenLinks?: boolean;
    menu: (id: number, x: number, y: number) => void;
    activate: (id: number) => void;
    close: (id: number) => void;
    /** Moves the tab `id` in front of the tab at `index`; the length of the list means the end. */
    reorder: (id: number, index: number) => void;
    onNewNote: () => void;
    onToggleSplit: () => void;
    onToggleLock: () => void;
    onToggleInspector: () => void;
  } = $props();

  let dragged = $state<number | null>(null);
  /** Position of the insertion line while dragging. */
  let insertAt = $state<number | null>(null);

  let strip = $state<HTMLElement>();
  let overflowing = $state(false);

  const measure = () => { if (strip) overflowing = strip.scrollWidth > strip.clientWidth; };
  $effect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(strip!);
    return () => observer.disconnect();
  });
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

<div class="tabbar-row">
  <!-- The strip itself takes drops behind the last tab. -->
  <div bind:this={strip} class="tabs" class:overflowing role="tablist" tabindex="-1" aria-label={t.openNotes}
    ondragover={(e) => { if (dragged !== null) { e.preventDefault(); insertAt = tabs.length; } }} ondrop={drop}>
    {#each tabs as tab, index (tab.id)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="tab" class:dirty={tab.dirty} class:active={tab.id === current} class:shown={tab.id === active || tab.id === side} class:conflict={tab.conflict}
        oncontextmenu={(e) => { e.preventDefault(); menu(tab.id, e.clientX, e.clientY); }}
        class:before={insertAt === index} class:after={insertAt === tabs.length && index === tabs.length - 1}
        draggable="true"
        ondragstart={(e) => {
          e.dataTransfer?.setData('text/plain', tab.path);
          e.dataTransfer?.setData('application/x-notwik-tab', String(tab.id));
          dragged = tab.id;
        }}
        ondragend={end} ondragover={(e) => over(e, index)} ondrop={drop}>
        <button type="button" role="tab" class="name" aria-selected={tab.id === current} title={tab.path}
          onclick={() => activate(tab.id)}
          onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
          onauxclick={(e) => { if (e.button === 1) close(tab.id); }}>
          {#if tab.conflict}<span class="glyph conflict-icon" aria-label={t.inConflict}><AlertTriangle size={13} /></span>{/if}
          {#if tab.id === side}<span class="glyph" aria-label={t.shownRight}><Columns2 size={13} /></span>{/if}
          <span class="title">{tab.title}</span>
          {#if tab.dirty}<span class="dirty-dot" aria-hidden="true"></span><span class="hidden">{t.unsaved}</span>{/if}
        </button>
        <button type="button" class="close" aria-label={t.closeTab(tab.title)} onclick={() => close(tab.id)}><X size={13} /></button>
      </div>
    {/each}
    {#if hasDocRoot}
      <button type="button" class="nw-btn-icon new-tab" aria-label={t.newNote} title={t.newNote} onclick={onNewNote}>
        <Plus size={15} />
      </button>
    {/if}
  </div>

  <div class="view-actions">
    <!-- Always shown (T167); usable only when they can act: the lock in split view, the split with two notes to show. -->
    <button type="button" class="nw-btn-icon" class:on={locked && side !== null} aria-pressed={locked && side !== null} disabled={side === null}
      aria-label={t.lockScroll} title={t.lockScroll} onclick={onToggleLock}>
      <Lock size={16} />
    </button>
    <button type="button" class="nw-btn-icon" class:on={side !== null} aria-pressed={side !== null} disabled={tabs.length < 2 && side === null}
      aria-label={side !== null ? t.closeSide : t.splitView} title={side !== null ? t.closeSide : t.splitView} onclick={onToggleSplit}>
      <Columns2 size={16} />
    </button>
    {#if tabs.length > 0}
      <button type="button" class="nw-btn-icon inspector-btn" class:on={inspectorOpen} aria-pressed={inspectorOpen}
        aria-label={inspectorOpen ? t.hideInspector : t.showInspector} title={inspectorOpen ? t.hideInspector : t.showInspector} onclick={onToggleInspector}>
        <PanelRight size={16} />
        {#if hasBrokenLinks}<span class="alert-dot" aria-hidden="true"></span>{/if}
      </button>
    {/if}
  </div>
</div>

<style>
  .tabbar-row {
    display: flex; align-items: stretch; justify-content: space-between;
    height: 36px; flex-shrink: 0;
    border-bottom: 1px solid var(--nw-border);
    background: var(--nw-panel-background);
  }
  .tabs { display: flex; align-items: flex-end; overflow: hidden; flex: 1; min-width: 0; gap: 2px; padding: 4px 6px 0; }
  .tabs.overflowing { overflow-x: scroll; }
  .tab {
    display: flex; align-items: center; flex-shrink: 0; max-width: 210px; height: 30px;
    border: 1px solid transparent; border-bottom: 0; border-radius: 6px 6px 0 0;
    background: var(--nw-tab-background); font-size: 13px; color: var(--nw-text-muted);
    transition: background 0.1s ease, color 0.1s ease;
  }
  .tab:hover { color: var(--nw-text); }
  .tab.shown { background: var(--nw-background); border-color: var(--nw-border); color: var(--nw-text); }
  .tab.active { background: var(--nw-background); border-color: var(--nw-border); color: var(--nw-text); font-weight: 600; }
  .tab.before { box-shadow: -3px 0 0 var(--nw-accent); }
  .tab.after { box-shadow: 3px 0 0 var(--nw-accent); }
  .tab.conflict { background: var(--nw-warning-background); }
  .name, .close { border: 0; background: none; font: inherit; color: inherit; cursor: pointer; }
  .name { display: flex; gap: 5px; align-items: center; min-width: 0; padding: 4px 4px 4px 10px; }
  .glyph { display: inline-flex; align-items: center; flex-shrink: 0; color: var(--nw-text-muted); }
  .conflict-icon { color: var(--nw-error); }
  .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-bottom: 2px solid transparent; }
  .dirty .title { border-bottom-color: var(--nw-conflict); }
  .dirty-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--nw-conflict); flex-shrink: 0; }
  /* Read by screen readers instead of the red line. */
  .hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .close {
    display: inline-flex; align-items: center; justify-content: center;
    width: 20px; height: 20px; margin-right: 4px; border-radius: 4px;
    color: var(--nw-text-soft); opacity: 0.75;
  }
  .close:hover { background: var(--nw-hover); color: var(--nw-text); opacity: 1; }
  .new-tab { align-self: center; flex-shrink: 0; width: 26px; height: 26px; margin-left: 2px; }
  .view-actions { display: flex; align-items: center; gap: 2px; padding: 0 8px; flex-shrink: 0; border-left: 1px solid var(--nw-border-light); }
  .inspector-btn { position: relative; }
  .alert-dot {
    position: absolute; top: 4px; right: 4px; width: 6px; height: 6px;
    border-radius: 50%; background: var(--nw-error);
  }
</style>
