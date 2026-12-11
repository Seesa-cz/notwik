<!-- Menu at the pointer; closes on choice, Escape or a click elsewhere. -->
<script lang="ts">
  import type { MenuItem } from './types';
  let { x, y, items, close }: { x: number; y: number; items: MenuItem[]; close: () => void } = $props();

  /** Keeps the menu inside the window and focuses the first usable item. */
  function place(menu: HTMLElement) {
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width - 4))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height - 4))}px`;
    menu.querySelector<HTMLButtonElement>('button:enabled')?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Escape') return close();
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:enabled')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  }
</script>

<!-- The layer also catches clicks over editor frames, which would not reach the window. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="layer" onpointerdown={(e) => { if (e.target === e.currentTarget) close(); }}
  oncontextmenu={(e) => { e.preventDefault(); if (e.target === e.currentTarget) close(); }}>
  <div class="menu" role="menu" tabindex="-1" use:place {onkeydown}>
    {#each items as item (item.label)}
      {#if item.checked === undefined}
        <button type="button" role="menuitem" disabled={item.disabled} title={item.title} onclick={() => { close(); item.run(); }}>{item.label}</button>
      {:else}
        <button type="button" role="menuitemcheckbox" aria-checked={item.checked} disabled={item.disabled} title={item.title} onclick={() => { close(); item.run(); }}><span class="check">{item.checked ? '✓' : ''}</span>{item.label}</button>
      {/if}
    {/each}
  </div>
</div>

<style>
  .layer { position: fixed; inset: 0; z-index: 2000; }
  .menu { position: fixed; display: flex; flex-direction: column; min-width: 200px; padding: 4px 0; background: var(--nw-background); border: 1px solid var(--nw-border-strong); border-radius: 6px; box-shadow: 0 4px 14px var(--nw-shadow); }
  button { border: 0; background: none; text-align: left; padding: 4px 14px; font: inherit; font-size: 14px; cursor: pointer; }
  button:hover:enabled, button:focus-visible { background: var(--nw-hover); }
  button:disabled { color: var(--nw-text-disabled); cursor: default; }
  .check { display: inline-block; width: 1.2em; margin-left: -0.4em; }
</style>
