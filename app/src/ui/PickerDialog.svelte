<!-- Picker of one item (a folder, a note): type to filter, arrows and Enter to choose. -->
<script lang="ts" generics="T">
  import Search from '@lucide/svelte/icons/search';
  import { t } from '../i18n';

  let { items, filter, key, label, detail, title, placeholder, done }: {
    items: T[];
    /** The items matching the typed text, in the order they are shown. */
    filter: (items: T[], query: string) => T[];
    key: (item: T) => string;
    label: (item: T) => string;
    /** Smaller second line under the label. */
    detail?: (item: T) => string;
    title: string;
    placeholder: string;
    /** null = cancelled. */
    done: (item: T | null, newTab?: boolean) => void;
  } = $props();

  let query = $state('');
  let active = $state(0);
  let results = $derived(filter(items, query));

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
    dialog.querySelector('input')?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') active = Math.min(active + 1, results.length - 1);
    else if (e.key === 'ArrowUp') active = Math.max(active - 1, 0);
    else if (e.key === 'Enter') done(results[active] ?? null, e.ctrlKey || e.metaKey);
    else return;
    e.preventDefault();
  }
</script>

<dialog use:show aria-label={title} oncancel={(e) => { e.preventDefault(); done(null); }}>
  <div class="picker-head">
    <Search size={16} class="icon" />
    <input class="nw-input" type="text" aria-label={title} {placeholder} bind:value={query} oninput={() => (active = 0)} {onkeydown} />
  </div>
  <ul>
    {#each results as item, i (key(item))}
      <li>
        <button type="button" class:active={i === active} onclick={(e) => done(item, e.ctrlKey || e.metaKey)}>
          <span class="item-label">{label(item)}</span>
          {#if detail}<small>{detail(item)}</small>{/if}
        </button>
      </li>
    {:else}
      <li class="none">{t.nothingFound}</li>
    {/each}
  </ul>
  <div class="footer">
    <button type="button" class="nw-btn" onclick={() => done(null)}>{t.cancel}</button>
  </div>
</dialog>

<style>
  dialog { padding: 12px; width: min(480px, 92vw); }
  .picker-head { position: relative; display: flex; align-items: center; }
  .picker-head :global(.icon) { position: absolute; left: 10px; color: var(--nw-text-hint); pointer-events: none; }
  input { width: 100%; box-sizing: border-box; padding: 7px 10px 7px 32px; font-size: 14px; }
  ul { list-style: none; margin: 8px 0; padding: 0; height: 280px; overflow: auto; border-top: 1px solid var(--nw-border-light); border-bottom: 1px solid var(--nw-border-light); }
  li button {
    display: block; width: 100%; border: 0; border-radius: var(--nw-radius-sm);
    background: none; text-align: left; padding: 6px 8px; font: inherit; cursor: pointer;
  }
  li button.active, li button:hover { background: var(--nw-hover); }
  .item-label { display: block; font-weight: 500; }
  small { display: block; color: var(--nw-text-hint); font-size: 12px; }
  .none { color: var(--nw-text-hint); padding: 10px 8px; }
  .footer { display: flex; justify-content: flex-end; }
</style>
