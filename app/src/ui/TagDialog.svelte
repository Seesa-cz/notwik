<!-- Choice of the tags to filter by, across the whole window; nothing changes until Apply. -->
<script lang="ts">
  import type { TagSort } from './types';
  import { fold, type TagMode } from '@notwik/core';
  import ArrowDownAZ from '@lucide/svelte/icons/arrow-down-a-z';
  import ArrowDownWideNarrow from '@lucide/svelte/icons/arrow-down-wide-narrow';
  import { t } from '../i18n';

  let { tags, selected, mode, sort, changeSort, apply, cancel }: {
    tags: { tag: string; count: number }[];
    selected: string[];
    mode: TagMode;
    sort: TagSort;
    changeSort: (sort: TagSort) => void;
    apply: (selected: string[], mode: TagMode) => void;
    cancel: () => void;
  } = $props();

  const CS_COLLATOR = new Intl.Collator('cs');
  let query = $state('');
  // The dialog is recreated on every opening, so the initial value is enough. Tags are kept folded.
  // svelte-ignore state_referenced_locally
  let checked = $state.raw(new Set(selected.map((tag) => fold(tag))));
  // svelte-ignore state_referenced_locally
  let currentMode = $state<TagMode>(mode);
  let foldedTags = $derived(tags.map((item) => ({ ...item, folded: fold(item.tag) })));
  let chosen = $derived(foldedTags.filter(({ folded }) => checked.has(folded)).map(({ tag }) => tag));
  let foldedQuery = $derived(fold(query.trim()));
  let shown = $derived(foldedTags
    .filter(({ folded }) => !foldedQuery || folded.includes(foldedQuery))
    .sort((a, b) => (sort === 'count' ? b.count - a.count : 0) || CS_COLLATOR.compare(a.tag, b.tag)));

  function toggle(folded: string) {
    const next = new Set(checked);
    if (!next.delete(folded)) next.add(folded);
    checked = next;
  }

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }

  // Escape would otherwise only empty the search field, and Enter on a checkbox differs between engines.
  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') cancel();
    else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) apply(chosen, currentMode);
    else return;
    e.preventDefault();
  }
</script>

<dialog use:show aria-label={t.tagFilter} {onkeydown} oncancel={(e) => { e.preventDefault(); cancel(); }}>
  <h2>{t.tagFilter}</h2>
  <div class="top">
    <input class="nw-input" type="search" aria-label={t.searchTag} placeholder={t.searchTag} bind:value={query} />
    <button type="button" class="nw-btn-icon sort" class:on={sort === 'name'} aria-pressed={sort === 'name'}
      aria-label={t.sortByName} title={t.sortByName} onclick={() => changeSort('name')}><ArrowDownAZ size={18} /></button>
    <button type="button" class="nw-btn-icon sort" class:on={sort === 'count'} aria-pressed={sort === 'count'}
      aria-label={t.sortByCount} title={t.sortByCount} onclick={() => changeSort('count')}><ArrowDownWideNarrow size={18} /></button>
    <div class="modes" role="group" aria-label={t.tagMatchMode}>
      <button type="button" class="nw-btn mode" class:on={currentMode === 'or'} aria-pressed={currentMode === 'or'} onclick={() => (currentMode = 'or')}>{t.tagModeOr}</button>
      <button type="button" class="nw-btn mode" class:on={currentMode === 'and'} aria-pressed={currentMode === 'and'} onclick={() => (currentMode = 'and')}>{t.tagModeAnd}</button>
    </div>
  </div>
  <div class="list">
    <div class="columns">
      {#each shown as { tag, count, folded } (tag)}
        <label title={tag}>
          <input type="checkbox" checked={checked.has(folded)} onchange={() => toggle(folded)} />
          <span>{tag}</span> <small>({count})</small>
        </label>
      {:else}
        <p>{t.nothingFound}</p>
      {/each}
    </div>
  </div>
  <div class="bottom">
    <span>{t.selectedCount(chosen.length)}</span>
    <button type="button" class="nw-btn" disabled={!chosen.length} onclick={() => (checked = new Set())}>{t.clearSelection}</button>
    <button type="button" class="nw-btn push" onclick={cancel}>{t.cancel}</button>
    <button type="button" class="nw-btn nw-btn-primary" onclick={() => apply(chosen, currentMode)}>{t.apply}</button>
  </div>
</dialog>

<style>
  dialog { box-sizing: border-box; width: calc(100vw - 32px); max-width: none; height: 70vh; padding: 16px; border: 1px solid var(--nw-border-strong); border-radius: 6px; }
  dialog[open] { display: flex; flex-direction: column; gap: 12px; }
  h2 { margin: 0; font-size: 16px; }
  .top, .bottom { display: flex; gap: 8px; align-items: center; }
  input[type='search'] { flex: 0 1 320px; padding: 4px 6px; font: inherit; }
  .sort { display: flex; padding: 5px; }
  .sort.on, .mode.on { background: var(--nw-hover); border-color: var(--nw-accent); }
  .modes { display: inline-flex; gap: 4px; margin-left: 4px; }
  .mode { padding: 4px 10px; font-size: 12.5px; }
  .list { flex: 1; min-height: 0; overflow: auto; border-block: 1px solid var(--nw-border); padding: 8px 0; }
  /* The columns grow with their content, so they fill top to bottom and the box around them scrolls. */
  .columns { column-width: 200px; column-gap: 16px; }
  label { display: flex; gap: 6px; align-items: center; padding: 2px 0; break-inside: avoid; cursor: pointer; }
  label span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { color: var(--nw-text-subtle); }
  p { margin: 0; color: var(--nw-text-hint); }
  .push { margin-left: auto; }
</style>
