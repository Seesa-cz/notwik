<!-- Tabs of the open notes: click activates, the cross or the middle button closes. -->
<script lang="ts">
  import type { Conflict } from '@notwik/core';
  import { t } from '../i18n/cs';

  export interface TabView { id: number; path: string; title: string; dirty: boolean; conflict: Conflict }

  let { tabs, active, activate, close }:
    { tabs: TabView[]; active: number | null; activate: (id: number) => void; close: (id: number) => void } = $props();
</script>

<div class="tabs" role="tablist" aria-label={t.openNotes}>
  {#each tabs as tab (tab.id)}
    <div class="tab" class:active={tab.id === active} class:conflict={tab.conflict}>
      <button type="button" role="tab" class="name" aria-selected={tab.id === active} title={tab.path}
        onclick={() => activate(tab.id)}
        onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
        onauxclick={(e) => { if (e.button === 1) close(tab.id); }}>
        {#if tab.conflict}<span aria-label={t.inConflict}>⚠</span>{/if}
        <span class="title">{tab.title}</span>
        {#if tab.dirty}<span aria-label={t.unsaved}>●</span>{/if}
      </button>
      <button type="button" class="close" aria-label={t.closeTab(tab.title)} onclick={() => close(tab.id)}>×</button>
    </div>
  {/each}
</div>

<style>
  .tabs { display: flex; overflow-x: auto; flex-shrink: 0; gap: 2px; padding: 4px 8px 0; border-bottom: 1px solid #d0d4d9; background: #f7f8fa; }
  .tab { display: flex; align-items: center; flex-shrink: 0; max-width: 220px; border: 1px solid #d0d4d9; border-bottom: 0; border-radius: 6px 6px 0 0; background: #eceef1; font-size: 13px; }
  .tab.active { background: #fff; font-weight: 600; }
  .tab.conflict { background: #fff3cd; }
  button { border: 0; background: none; font: inherit; cursor: pointer; }
  .name { display: flex; gap: 4px; align-items: center; min-width: 0; padding: 4px 4px 4px 10px; }
  .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .close { padding: 2px 8px; color: #666; }
</style>
