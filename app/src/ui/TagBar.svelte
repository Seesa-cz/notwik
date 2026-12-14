<!-- Tags of the open note (part of PropertiesPanel): chips with removal and an input (Enter or comma adds). -->
<script lang="ts">
  import { parseTags } from '@notwik/core';
  import X from '@lucide/svelte/icons/x';
  import { t } from '../i18n';

  let { tags, change }: { tags: string[]; change: (tags: string[]) => void } = $props();

  let text = $state('');

  function add() {
    const next = parseTags([...tags, text].join(','));
    text = '';
    if (next.length !== tags.length) change(next);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    }
  }
</script>

<div class="tags">
  {#if tags.length}
    <div class="chip-list">
      {#each tags as tag (tag)}
        <span class="tag">
          <span>{tag}</span>
          <button type="button" aria-label={t.removeTag(tag)} onclick={() => change(tags.filter((x) => x !== tag))}><X size={11} /></button>
        </span>
      {/each}
    </div>
  {/if}
  <input class="nw-input" type="text" placeholder={t.addTag} aria-label={t.addTag} bind:value={text} {onkeydown} onblur={add} />
</div>

<style>
  .tags { display: flex; flex-direction: column; gap: 6px; }
  .chip-list { display: flex; flex-wrap: wrap; gap: 5px; }
  .tag {
    display: inline-flex; align-items: center; gap: 3px;
    padding: 2px 6px 2px 8px; border-radius: 99px;
    background: var(--nw-header-background); font-size: 12px;
  }
  .tag button {
    display: inline-flex; align-items: center; border: 0; background: none;
    cursor: pointer; padding: 1px; color: var(--nw-text-muted); border-radius: 50%;
  }
  .tag button:hover { background: var(--nw-hover); color: var(--nw-text); }
  input { width: 100%; box-sizing: border-box; padding: 4px 8px; font-size: 13px; }
</style>
