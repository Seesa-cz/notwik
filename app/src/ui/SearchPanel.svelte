<!-- Search box, tag filter button and results; the results take the place of the tree while a search is active. -->
<script lang="ts">
  import type { SearchHit } from '@notwik/core';
  import type { Snippet } from 'svelte';
  import { t } from '../i18n/cs';

  let { query = $bindable(), selected = $bindable(), tags, results, openPath, open, actions, chooseTags }: {
    query: string;
    selected: string[];
    tags: { tag: string; count: number }[];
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
  {#if tags.length}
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
  input { width: 100%; box-sizing: border-box; padding: 4px 6px; font: inherit; }
  .tags { margin-top: 6px; }
  .tags.on { background: #dbe7f5; }
  .results { flex: 1; overflow: auto; list-style: none; margin: 0; padding: 0; }
  .results button { display: block; width: 100%; border: 0; border-top: 1px solid #e3e6ea; background: none; text-align: left; padding: 5px 8px; font: inherit; cursor: pointer; }
  .results button:hover { background: #eef1f4; }
  .results button.open { background: #dbe7f5; }
  .results small, .results span { display: block; color: #6b7480; font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
  .results small { white-space: nowrap; }
  .results span { max-height: 2.6em; line-height: 1.3em; }
  .none { color: #777; padding: 6px 12px; }
</style>
