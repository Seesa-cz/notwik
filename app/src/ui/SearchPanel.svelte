<!-- Search box, tag filter button and results; the results take the place of the tree while a search is active. -->
<script lang="ts">
  import type { SearchHit } from '@notwik/core';
  import type { Snippet } from 'svelte';
  import { t } from '../i18n';

  let { query = $bindable(), selected = $bindable(), byMeaning = $bindable(), semanticAvailable, tags, indexing, results, openPath, open, actions, chooseTags }: {
    query: string;
    selected: string[];
    /** Search by meaning (the semantic service) instead of words. */
    byMeaning: boolean;
    semanticAvailable: boolean;
    tags: { tag: string; count: number }[];
    /** Index build progress; shown instead of the tag button. */
    indexing: { done: number; total: number } | null;
    results: SearchHit[] | null;
    openPath: string | null;
    /** `newTab` = Ctrl or middle click, Ctrl+Enter. */
    open: (path: string, newTab?: boolean) => void;
    /** Shown between the search controls and the results or the tree. */
    actions: Snippet;
    /** Opens the dialog that changes `selected`. */
    chooseTags: () => void;
  } = $props();

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      query = '';
      selected = [];
    } else if (e.key === 'Enter' && results?.length) {
      open(results[0].path, e.ctrlKey || e.metaKey);
    }
  }
</script>

<div class="search">
  <input type="search" id="search" aria-label={t.search} placeholder={t.search} bind:value={query} {onkeydown} />
  {#if semanticAvailable}
    <label class="meaning"><input type="checkbox" bind:checked={byMeaning} /> {t.semanticByMeaning}</label>
  {/if}
  {#if indexing}
    <div class="indexing" role="progressbar" aria-label={t.indexing} aria-valuemin={0} aria-valuemax={indexing.total} aria-valuenow={indexing.done}>
      <span>{t.indexing}</span><span>{t.indexingCount(indexing.done, indexing.total)}</span>
      <div class="bar"><div style:width="{(indexing.done / indexing.total) * 100}%"></div></div>
    </div>
  {:else if tags.length}
    <button type="button" class="tags" class:on={selected.length} aria-haspopup="dialog" title={t.tagFilter} onclick={chooseTags}>
      {t.tagButton(selected.length)}
    </button>
  {/if}
</div>
{@render actions()}
{#if results}
  <ul class="results">
    {#each results as hit (hit.path)}
      <li>
        <button type="button" class:open={openPath === hit.path} title={hit.path}
          onclick={(e) => open(hit.path, e.ctrlKey || e.metaKey)}
          onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
          onauxclick={(e) => { if (e.button === 1) open(hit.path, true); }}>
          <strong>{hit.title}</strong>
          <small>{hit.path}</small>
          <span>{hit.snippet}</span>
        </button>
      </li>
    {:else}
      <li class="none">{t.nothingFound}</li>
    {/each}
  </ul>
{/if}

<style>
  .search { padding: 0 8px 6px; }
  /* Only the search field: the checkbox below must keep its natural size. */
  input[type='search'] { width: 100%; box-sizing: border-box; padding: 4px 6px; font: inherit; }
  .meaning { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 13px; }
  .tags { margin-top: 6px; }
  .tags.on { background: var(--nw-hover); }
  .indexing { margin-top: 6px; display: flex; flex-wrap: wrap; justify-content: space-between; color: var(--nw-text-subtle); font-size: 12px; }
  .bar { flex-basis: 100%; height: 3px; margin-top: 3px; background: var(--nw-track-background); }
  .bar div { height: 100%; background: var(--nw-accent); transition: width 0.15s; }
  .results { flex: 1; overflow: auto; list-style: none; margin: 0; padding: 0; }
  .results button { display: block; width: 100%; border: 0; border-top: 1px solid var(--nw-border-light); background: none; text-align: left; padding: 5px 8px; font: inherit; cursor: pointer; }
  .results button:hover { background: var(--nw-muted-background); }
  .results button.open { background: var(--nw-hover); }
  .results small, .results span { display: block; color: var(--nw-text-subtle); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
  .results small { white-space: nowrap; }
  .results span { max-height: 2.6em; line-height: 1.3em; }
  .none { color: var(--nw-text-hint); padding: 6px 12px; }
</style>
