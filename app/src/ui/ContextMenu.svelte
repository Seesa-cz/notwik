<!-- Menu at the pointer; closes on choice, Escape or a click elsewhere. -->
<script lang="ts" module>
  export interface MenuItem { label: string; run: () => void; disabled?: boolean; /** A line above the item. */ separator?: boolean }
</script>

<script lang="ts">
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
      {#if item.separator}<hr />{/if}
      <button type="button" role="menuitem" disabled={item.disabled} onclick={() => { close(); item.run(); }}>{item.label}</button>
    {/each}
  </div>
</div>

<style>
  .layer { position: fixed; inset: 0; z-index: 2000; }
  .menu { position: fixed; display: flex; flex-direction: column; min-width: 200px; max-height: calc(100vh - 16px); overflow-y: auto; padding: 4px 0; background: #fff; border: 1px solid #bbb; border-radius: 6px; box-shadow: 0 4px 14px rgb(0 0 0 / 18%); }
  hr { width: 100%; margin: 4px 0; border: 0; border-top: 1px solid #ddd; }
  button { flex-shrink: 0; border: 0; background: none; text-align: left; padding: 4px 14px; font: inherit; font-size: 14px; cursor: pointer; }
  button:hover:enabled, button:focus-visible { background: #dbe7f5; }
  button:disabled { color: #999; cursor: default; }
</style>
