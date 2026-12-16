<!-- Search box, tag filter button, active tag chips and results; results replace the tree while active. -->
<script lang="ts">
  import type { SearchHit, TagMode } from '@notwik/core';
  import type { Snippet } from 'svelte';
  import Search from '@lucide/svelte/icons/search';
  import Tag from '@lucide/svelte/icons/tag';
  import X from '@lucide/svelte/icons/x';
  import { t } from '../i18n';

  let { query = $bindable(), selected = $bindable(), tagMode = $bindable('or'), byMeaning = $bindable(), semanticAvailable, tags, indexing, results, openPath, open, actions, chooseTags }: {
    query: string;
    selected: string[];
    tagMode?: TagMode;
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

  function clearAll() {
    query = '';
    selected = [];
  }
</script>

<div class="search">
  <div class="input-wrap">
    <Search size={14} class="search-icon" />
    <input class="nw-input" type="search" id="search" aria-label={t.search} placeholder={t.search} bind:value={query} {onkeydown} />
    {#if query || selected.length}
      <button type="button" class="clear-btn" aria-label={t.clearSearch} title={t.clearSearch} onclick={clearAll}>
        <X size={13} />
      </button>
    {/if}
  </div>

  {#if semanticAvailable || indexing || tags.length}
    <div class="filters-row">
      {#if indexing}
        <div class="indexing" role="progressbar" aria-label={t.indexing} aria-valuemin={0} aria-valuemax={indexing.total} aria-valuenow={indexing.done}>
          <span>{t.indexing}</span><span>{t.indexingCount(indexing.done, indexing.total)}</span>
          <div class="bar"><div style:width="{(indexing.done / indexing.total) * 100}%"></div></div>
        </div>
      {:else if tags.length}
        <button type="button" class="nw-btn-ghost tags" class:on={selected.length} aria-haspopup="dialog" title={t.tagFilter} onclick={chooseTags}>
          <Tag size={13} />
          <span>{t.tagButton(selected.length)}</span>
        </button>
      {/if}
      {#if semanticAvailable}
        <label class="meaning" class:on={byMeaning}>
          <input type="checkbox" bind:checked={byMeaning} />
          <span>{t.semanticByMeaning}</span>
        </label>
      {/if}
    </div>
  {/if}

  {#if selected.length}
    <div class="active-tags">
      {#if selected.length > 1}
        <button type="button" class="mode-chip" aria-label={t.tagMatchMode}
          title={tagMode === 'and' ? t.tagModeAnd : t.tagModeOr}
          onclick={() => (tagMode = tagMode === 'or' ? 'and' : 'or')}>
          {tagMode === 'and' ? t.tagModeShortAnd : t.tagModeShortOr}
        </button>
      {/if}
      {#each selected as tag (tag)}
        <span class="tag-chip">
          <span>{tag}</span>
          <button type="button" aria-label={t.removeTag(tag)} onclick={() => (selected = selected.filter((x) => x !== tag))}><X size={11} /></button>
        </span>
      {/each}
    </div>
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
  .search { display: flex; flex-direction: column; gap: 6px; padding: 8px 8px 6px; }
  .input-wrap { position: relative; display: flex; align-items: center; }
  .input-wrap :global(.search-icon) { position: absolute; left: 8px; color: var(--nw-text-hint); pointer-events: none; }
  input[type='search'] { width: 100%; box-sizing: border-box; padding: 5px 26px 5px 28px; font-size: 13px; }
  .clear-btn {
    position: absolute; right: 5px; display: flex; align-items: center; justify-content: center;
    width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px;
    background: none; color: var(--nw-text-muted); cursor: pointer;
  }
  .clear-btn:hover { background: var(--nw-hover); color: var(--nw-text); }

  .filters-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tags { padding: 3px 8px; font-size: 12.5px; border: 1px solid var(--nw-border); background: var(--nw-background); }
  .tags.on { border-color: var(--nw-accent); background: var(--nw-hover); color: var(--nw-text); }

  .meaning {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 3px 8px; border-radius: var(--nw-radius-md);
    border: 1px solid var(--nw-border); background: var(--nw-background);
    font-size: 12.5px; color: var(--nw-text-muted); cursor: pointer;
  }
  .meaning.on { border-color: var(--nw-accent); background: var(--nw-hover); color: var(--nw-text); }
  .meaning input { width: auto; margin: 0; cursor: pointer; }

  .active-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .mode-chip {
    padding: 1px 7px; border-radius: 99px; border: 1px solid var(--nw-accent);
    background: var(--nw-hover); color: var(--nw-text); font: inherit; font-size: 11px; font-weight: 600; cursor: pointer;
  }
  .tag-chip {
    display: inline-flex; align-items: center; gap: 3px;
    padding: 1px 6px; border-radius: 99px;
    background: var(--nw-selected); font-size: 12px;
  }
  .tag-chip button { display: inline-flex; padding: 0; border: 0; background: none; cursor: pointer; color: var(--nw-text-muted); }
  .tag-chip button:hover { color: var(--nw-text); }

  .indexing { flex: 1; display: flex; flex-wrap: wrap; justify-content: space-between; color: var(--nw-text-subtle); font-size: 12px; }
  .bar { flex-basis: 100%; height: 3px; margin-top: 3px; border-radius: 2px; background: var(--nw-track-background); overflow: hidden; }
  .bar div { height: 100%; background: var(--nw-accent); transition: width 0.15s; }

  .results { flex: 1; overflow: auto; list-style: none; margin: 0; padding: 4px 0; border-top: 1px solid var(--nw-border-light); }
  .results button {
    display: block; width: 100%; border: 0; border-bottom: 1px solid var(--nw-border-light);
    background: none; text-align: left; padding: 7px 10px; font: inherit; cursor: pointer;
  }
  .results button:hover { background: var(--nw-muted-background); }
  .results button.open { background: var(--nw-selected); }
  .results strong { display: block; font-size: 13px; font-weight: 600; }
  .results small, .results span { display: block; color: var(--nw-text-subtle); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
  .results small { white-space: nowrap; }
  .results span { max-height: 2.6em; line-height: 1.3em; margin-top: 2px; }
  .none { color: var(--nw-text-hint); padding: 12px; font-size: 13px; }
</style>
