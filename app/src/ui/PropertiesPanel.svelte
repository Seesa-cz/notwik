<!-- Properties of the open note, stored as <meta> in its head; collapsed it shows only status and tags. -->
<script lang="ts">
  import type { NoteProperties } from '@notwik/core';
  import { dateLocale, t } from '../i18n';
  import TagBar from './TagBar.svelte';

  let { open = $bindable(), readOnly = false, properties, tags, statuses, change, changeTags, authorEntered }: {
    open: boolean;
    /** A Markdown note (T145): values from its frontmatter, not editable. */
    readOnly?: boolean;
    properties: NoteProperties;
    tags: string[];
    statuses: string[];
    change: (name: 'author' | 'status', value: string) => void;
    changeTags: (tags: string[]) => void;
    authorEntered: (author: string) => void;
  } = $props();

  /** A date without time stays without time; anything unreadable is shown as written. */
  function format(value: string): string {
    if (!value) return '—';
    const day = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = new Date(day ? `${value}T00:00` : value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString(dateLocale(), day ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' });
  }

  // Values are stored while typing, so that Ctrl+S never misses them; spaces are trimmed on leaving the field.
  function commit(name: 'author' | 'status', input: HTMLInputElement) {
    const value = input.value.trim();
    change(name, value);
    if (name === 'author') authorEntered(value);
  }
</script>

<section class="properties" aria-label={t.properties}>
  <button type="button" class="toggle" aria-expanded={open} onclick={() => (open = !open)}>
    {open ? '▾' : '▸'} {t.properties}
  </button>
  {#if open}
    <div class="grid">
      <label for="prop-status">{t.noteStatus}</label>
      <input id="prop-status" type="text" list="prop-statuses" value={properties.status} readonly={readOnly}
        oninput={(e) => change('status', e.currentTarget.value)} onchange={(e) => commit('status', e.currentTarget)} />
      <datalist id="prop-statuses">
        {#each statuses as status (status)}<option value={status}></option>{/each}
      </datalist>
      <label for="prop-author">{t.author}</label>
      <input id="prop-author" type="text" value={properties.author} readonly={readOnly}
        oninput={(e) => change('author', e.currentTarget.value)} onchange={(e) => commit('author', e.currentTarget)} />
      <span class="label">{t.created}</span>
      <span title={properties.created}>{format(properties.created)}</span>
      <span class="label">{t.modified}</span>
      <span title={properties.modified}>{format(properties.modified)}</span>
      <span class="label">{t.tags}</span>
      {#if readOnly}
        <span class="chips">{#each tags as tag (tag)}<span class="chip">{tag}</span>{/each}</span>
      {:else}
        <TagBar {tags} change={changeTags} />
      {/if}
    </div>
  {:else}
    {#if properties.status}<span class="chip status">{properties.status}</span>{/if}
    {#each tags as tag (tag)}<span class="chip">{tag}</span>{/each}
  {/if}
</section>

<style>
  .properties { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 0 8px 6px; font-size: 13px; }
  .toggle { border: 0; background: none; cursor: pointer; font: inherit; padding: 0; color: var(--nw-text-muted); }
  .grid { flex-basis: 100%; display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; align-items: center; }
  .grid > label, .label { color: var(--nw-text-muted); }
  input { border: 0; border-bottom: 1px solid var(--nw-border-input); font: inherit; max-width: 280px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { padding: 1px 8px; border-radius: 10px; background: var(--nw-header-background); }
  .chip.status { background: var(--nw-success-background); }
</style>
