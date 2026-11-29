<!-- Left panel: App menu and toggle on top; resizable by its right edge, collapsible to a narrow rail. -->
<script lang="ts" module>
  export interface NavigationState { width: number; collapsed: boolean }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Menu from '@lucide/svelte/icons/menu';
  import { t } from '../i18n/cs';

  const MIN = 200;
  const MAX = 600;
  /** In a narrower window the panel collapses by itself. */
  const NARROW = 800;

  let { state: stored, change, menu, menuDisabled, menuTitle, dragOutside, children }: {
    state: NavigationState;
    /** The user's choice, to be remembered. */
    change: (next: NavigationState) => void;
    menu: (x: number, y: number) => void;
    menuDisabled: boolean;
    menuTitle: string;
    /** A dragged tree entry left the panel. */
    dragOutside: () => void;
    children: Snippet;
  } = $props();

  let windowWidth = $state(window.innerWidth);
  let narrow = $derived(windowWidth < NARROW);
  /** Opened by hand in a narrow window; not remembered. */
  let openedNarrow = $state(false);
  /** State while the edge is being dragged; stored when the pointer is released. */
  let dragging = $state.raw<NavigationState | null>(null);
  let shown = $derived(dragging ?? stored);
  let collapsed = $derived(dragging ? dragging.collapsed : narrow ? !openedNarrow : stored.collapsed);

  $effect(() => { if (!narrow) openedNarrow = false; });

  export function show() {
    if (!collapsed) return;
    if (narrow) openedNarrow = true;
    if (stored.collapsed) change({ ...stored, collapsed: false });
  }

  function toggle() {
    if (collapsed) return show();
    // In a narrow window closing only undoes the temporary opening.
    if (narrow) openedNarrow = false;
    else change({ ...stored, collapsed: true });
  }

  function start(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = { width: stored.width, collapsed };
  }

  function drag(e: PointerEvent) {
    if (!dragging) return;
    // Collapsing by dragging keeps the width the panel had before.
    dragging = e.clientX < MIN
      ? { width: stored.width, collapsed: true }
      : { width: Math.round(Math.min(e.clientX, MAX)), collapsed: false };
  }

  function end() {
    const next = dragging;
    dragging = null;
    if (!next) return;
    if (narrow) openedNarrow = !next.collapsed;
    // A narrow window must not overwrite the choice made for a wide one by collapsing.
    const keep = narrow && next.collapsed ? stored.collapsed : next.collapsed;
    if (next.width !== stored.width || keep !== stored.collapsed) change({ width: next.width, collapsed: keep });
  }

  function openMenu(e: MouseEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu(box.left, box.bottom + 2);
  }
</script>

<svelte:window bind:innerWidth={windowWidth} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<aside aria-label={t.navigation} class:collapsed style:width={collapsed ? null : `${shown.width}px`}
  ondragleave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dragOutside(); }}>
  <div class="head">
    <button type="button" onclick={openMenu} disabled={menuDisabled} aria-label={t.appMenu} aria-haspopup="menu"
      title={menuTitle ? `${t.appMenu} — ${menuTitle}` : t.appMenu}><Menu size={18} /></button>
    <button type="button" onclick={toggle} aria-expanded={!collapsed}
      aria-label={collapsed ? t.showNavigation : t.hideNavigation} title={collapsed ? t.showNavigation : t.hideNavigation}>
      {#if collapsed}<ChevronRight size={18} />{:else}<ChevronLeft size={18} />{/if}
    </button>
  </div>
  <!-- The content stays mounted, so the search text and the scroll position survive collapsing. -->
  <div class="content">{@render children()}</div>
</aside>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="edge" class:resizing={dragging} title={t.resizeNavigation}
  onpointerdown={start} onpointermove={drag} onpointerup={end} onpointercancel={() => (dragging = null)}></div>
<!-- Editor frames would swallow the pointer while the edge is being dragged. -->
{#if dragging}<div class="shield"></div>{/if}

<style>
  aside { display: flex; flex-direction: column; flex-shrink: 0; min-height: 0; background: #f7f8fa; }
  aside.collapsed { width: 44px; }
  .head { display: flex; justify-content: space-between; gap: 6px; padding: 6px 8px; }
  .collapsed .head { flex-direction: column; align-items: center; padding: 6px 0; }
  .head button { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; }
  .content { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .collapsed .content { display: none; }
  .edge { flex-shrink: 0; width: 5px; cursor: col-resize; background: #d0d4d9; touch-action: none; }
  .edge:hover, .edge.resizing { background: #3b7dd8; }
  .shield { position: fixed; inset: 0; z-index: 1500; cursor: col-resize; }
</style>
