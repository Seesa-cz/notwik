<!-- Left panel: Activity Rail (44 px, always visible) + resizable/collapsible Sidebar. -->
<script lang="ts">
  import type { NavigationState } from './types';
  import type { Snippet } from 'svelte';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Compass from '@lucide/svelte/icons/compass';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import FolderTree from '@lucide/svelte/icons/folder-tree';
  import Menu from '@lucide/svelte/icons/menu';
  import Search from '@lucide/svelte/icons/search';
  import Settings from '@lucide/svelte/icons/settings';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { t } from '../i18n';

  const MIN = 220;
  const MAX = 560;
  /** In a narrower window the panel collapses by itself. */
  const NARROW = 800;

  let {
    state: stored,
    change,
    menu,
    menuDisabled,
    menuTitle,
    docRootName,
    hasDocRoot,
    onFocusSearch,
    onQuickOpen,
    onOpenTrash,
    onOpenSettings,
    dragOutside,
    children,
  }: {
    state: NavigationState;
    /** The user's choice, to be remembered. */
    change: (next: NavigationState) => void;
    menu: (x: number, y: number) => void;
    menuDisabled: boolean;
    menuTitle: string;
    docRootName: string;
    hasDocRoot: boolean;
    onFocusSearch: () => void;
    onQuickOpen: () => void;
    onOpenTrash: () => void;
    onOpenSettings: () => void;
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
    const width = e.clientX - 44;
    dragging = width < MIN
      ? { width: stored.width, collapsed: true }
      : { width: Math.round(Math.min(width, MAX)), collapsed: false };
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
    menu(box.right + 4, box.top);
  }
</script>

<svelte:window bind:innerWidth={windowWidth} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<aside aria-label={t.navigation} class:collapsed
  ondragleave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dragOutside(); }}>
  <div class="rail">
    <div class="rail-group">
      <button type="button" class="nw-btn-icon" onclick={openMenu} disabled={menuDisabled} aria-label={t.appMenu} aria-haspopup="menu"
        title={menuTitle ? `${t.appMenu} — ${menuTitle}` : t.appMenu}><Menu size={18} /></button>
      <button type="button" class="nw-btn-icon" class:on={!collapsed} onclick={toggle} aria-expanded={!collapsed}
        aria-label={t.explorer} title={collapsed ? t.showNavigation : t.hideNavigation}><FolderTree size={18} /></button>
      <button type="button" class="nw-btn-icon" onclick={onFocusSearch} disabled={!hasDocRoot}
        aria-label={t.search} title={t.search}><Search size={18} /></button>
      <button type="button" class="nw-btn-icon" onclick={onQuickOpen} disabled={!hasDocRoot}
        aria-label={t.quickOpen} title={t.quickOpen}><Compass size={18} /></button>
    </div>
    <div class="rail-group">
      <button type="button" class="nw-btn-icon" onclick={onOpenTrash} disabled={menuDisabled || !hasDocRoot}
        aria-label={t.trash} title={t.trash}><Trash2 size={18} /></button>
      <button type="button" class="nw-btn-icon" onclick={onOpenSettings} disabled={menuDisabled}
        aria-label={t.settings} title={t.settings}><Settings size={18} /></button>
      <button type="button" class="nw-btn-icon" onclick={toggle} aria-expanded={!collapsed}
        aria-label={collapsed ? t.showNavigation : t.hideNavigation} title={collapsed ? t.showNavigation : t.hideNavigation}>
        {#if collapsed}<ChevronRight size={16} />{:else}<ChevronLeft size={16} />{/if}
      </button>
    </div>
  </div>

  <!-- The content stays mounted, so the search text and the scroll position survive collapsing. -->
  <div class="sidebar" style:width={`${shown.width}px`}>
    <div class="sidebar-head">
      <span class="docroot" title={menuTitle || t.noDocRoot}>
        <FolderOpen size={14} />
        <span class="docroot-name">{docRootName || 'notwik'}</span>
      </span>
    </div>
    <div class="content">{@render children()}</div>
  </div>
</aside>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="edge" class:resizing={dragging} title={t.resizeNavigation}
  onpointerdown={start} onpointermove={drag} onpointerup={end} onpointercancel={() => (dragging = null)}></div>
<!-- Editor frames would swallow the pointer while the edge is being dragged. -->
{#if dragging}<div class="shield"></div>{/if}

<style>
  aside { display: flex; flex-shrink: 0; min-height: 0; background: var(--nw-panel-background); }
  .rail {
    display: flex; flex-direction: column; justify-content: space-between; align-items: center;
    width: 44px; flex-shrink: 0; padding: 8px 0;
    border-right: 1px solid var(--nw-border);
    background: var(--nw-panel-background);
  }
  .rail-group { display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .rail button { width: 32px; height: 32px; }
  .sidebar { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .collapsed .sidebar { display: none; }
  .sidebar-head {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
    height: 36px; padding: 0 10px; flex-shrink: 0;
    border-bottom: 1px solid var(--nw-border-light);
  }
  .docroot { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; font-size: 13px; color: var(--nw-text); }
  .docroot-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .content { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .edge { flex-shrink: 0; width: 4px; cursor: col-resize; background: var(--nw-border); touch-action: none; transition: background 0.12s; }
  .edge:hover, .edge.resizing { background: var(--nw-accent); }
  .shield { position: fixed; inset: 0; z-index: 1500; cursor: col-resize; }
</style>
