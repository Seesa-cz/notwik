<!-- Note picker for inserting a link: type to search, arrows and Enter to choose. -->
<script lang="ts">
  import { searchNotes, type IndexedNote } from '@notwik/core';
  import { t } from '../i18n/cs';

  let { notes, done }: { notes: IndexedNote[]; done: (note: IndexedNote | null) => void } = $props();

  let query = $state('');
  let active = $state(0);
  let results = $derived(searchNotes(notes, query));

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
  <input type="text" aria-label={t.searchNotes} placeholder={t.searchNotes} bind:value={query} oninput={() => (active = 0)} {onkeydown} />
  <ul>
    {#each results as note, i (note.path)}
      <li><button type="button" class:active={i === active} onclick={() => done(note)}>{note.title}<small>{note.path}</small></button></li>
    {:else}
      <li class="none">{t.nothingFound}</li>
    {/each}
  </ul>
  <div><button type="button" onclick={() => done(null)}>{t.cancel}</button></div>
</dialog>

<style>
  dialog { border: 1px solid #bbb; border-radius: 6px; padding: 12px; width: 420px; }
  input { width: 100%; box-sizing: border-box; padding: 4px 6px; font: inherit; }
  ul { list-style: none; margin: 8px 0; padding: 0; height: 260px; overflow: auto; }
  li button { display: block; width: 100%; border: 0; background: none; text-align: left; padding: 4px 6px; font: inherit; cursor: pointer; }
  li button.active, li button:hover { background: #dbe7f5; }
  small { display: block; color: #777; }
  .none { color: #777; padding: 4px 6px; }
  div { display: flex; justify-content: flex-end; }
</style>
