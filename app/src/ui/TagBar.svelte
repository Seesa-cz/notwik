<!-- Tags of the open note (part of PropertiesPanel): chips with removal and an input (Enter or comma adds). -->
<script lang="ts">
  import { parseTags } from '@notwik/core';
  import { t } from '../i18n/cs';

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
  {#each tags as tag (tag)}
    <span class="tag">{tag}<button type="button" aria-label={t.removeTag(tag)} onclick={() => change(tags.filter((x) => x !== tag))}>×</button></span>
  {/each}
  <input type="text" placeholder={t.addTag} aria-label={t.addTag} bind:value={text} {onkeydown} onblur={add} />
</div>

<style>
  .tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .tag { display: inline-flex; align-items: center; gap: 2px; padding: 1px 4px 1px 8px; border-radius: 10px; background: var(--nw-header-background); font-size: 13px; }
  .tag button { border: 0; background: none; cursor: pointer; padding: 0 2px; }
  input { border: 0; border-bottom: 1px solid var(--nw-border-input); font: inherit; font-size: 13px; width: 140px; }
</style>
