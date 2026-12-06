<!-- Picker of one item (a folder, a note): type to filter, arrows and Enter to choose. -->
<script lang="ts" generics="T">
  import { t } from '../i18n/cs';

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
    done: (item: T | null) => void;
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
    else if (e.key === 'Enter') done(results[active] ?? null);
    else return;
    e.preventDefault();
  }
</script>

<dialog use:show oncancel={(e) => { e.preventDefault(); done(null); }}>
  <input type="text" aria-label={title} {placeholder} bind:value={query} oninput={() => (active = 0)} {onkeydown} />
  <ul>
    {#each results as item, i (key(item))}
      <li>
        <button type="button" class:active={i === active} onclick={() => done(item)}>
          {label(item)}{#if detail}<small>{detail(item)}</small>{/if}
        </button>
      </li>
    {:else}
      <li class="none">{t.nothingFound}</li>
    {/each}
  </ul>
  <div><button type="button" onclick={() => done(null)}>{t.cancel}</button></div>
</dialog>

<style>
  dialog { border: 1px solid var(--nw-border-strong); border-radius: 6px; padding: 12px; width: 420px; }
  input { width: 100%; box-sizing: border-box; padding: 4px 6px; font: inherit; }
  ul { list-style: none; margin: 8px 0; padding: 0; height: 260px; overflow: auto; }
  li button { display: block; width: 100%; border: 0; background: none; text-align: left; padding: 4px 6px; font: inherit; cursor: pointer; }
  li button.active, li button:hover { background: var(--nw-hover); }
  small { display: block; color: var(--nw-text-hint); }
  .none { color: var(--nw-text-hint); padding: 4px 6px; }
  div { display: flex; justify-content: flex-end; }
</style>
