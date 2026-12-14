<!-- Properties of the open note, stored as <meta> in its head; rendered as a vertical card inside the Inspector. -->
<script lang="ts">
  import type { NoteProperties } from '@notwik/core';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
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
    {#if open}<ChevronDown size={14} />{:else}<ChevronRight size={14} />{/if}
    <span>{t.properties}</span>
  </button>
  {#if open}
    <div class="grid">
      <div class="field">
        <label for="prop-status">{t.noteStatus}</label>
        <input class="nw-input" id="prop-status" type="text" list="prop-statuses" value={properties.status} readonly={readOnly}
          oninput={(e) => change('status', e.currentTarget.value)} onchange={(e) => commit('status', e.currentTarget)} />
        <datalist id="prop-statuses">
          {#each statuses as status (status)}<option value={status}></option>{/each}
        </datalist>
      </div>
      <div class="field">
        <label for="prop-author">{t.author}</label>
        <input class="nw-input" id="prop-author" type="text" value={properties.author} readonly={readOnly}
          oninput={(e) => change('author', e.currentTarget.value)} onchange={(e) => commit('author', e.currentTarget)} />
      </div>
      <div class="field">
        <span class="label">{t.tags}</span>
        {#if readOnly}
          <span class="chips">{#each tags as tag (tag)}<span class="chip">{tag}</span>{/each}</span>
        {:else}
          <TagBar {tags} change={changeTags} />
        {/if}
      </div>
      <div class="dates">
        <div><span class="label">{t.created}:</span> <span title={properties.created}>{format(properties.created)}</span></div>
        <div><span class="label">{t.modified}:</span> <span title={properties.modified}>{format(properties.modified)}</span></div>
      </div>
    </div>
  {:else}
    <div class="collapsed-chips">
      {#if properties.status}<span class="chip status">{properties.status}</span>{/if}
      {#each tags as tag (tag)}<span class="chip">{tag}</span>{/each}
    </div>
  {/if}
</section>

<style>
  .properties { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--nw-border-light); font-size: 13px; }
  .toggle {
    display: flex; align-items: center; gap: 5px; width: 100%;
    border: 0; background: none; cursor: pointer; font: inherit; font-weight: 600;
    padding: 0; color: var(--nw-text); text-align: left;
  }
  .grid { display: flex; flex-direction: column; gap: 10px; }
  .field { display: flex; flex-direction: column; gap: 4px; }
  .field > label, .label { font-size: 12px; color: var(--nw-text-muted); }
  input { width: 100%; box-sizing: border-box; padding: 4px 8px; font-size: 13px; }
  input[readonly] { background: var(--nw-muted-background); color: var(--nw-text-muted); }
  .dates { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--nw-text-subtle); padding-top: 4px; border-top: 1px solid var(--nw-border-light); }
  .chips, .collapsed-chips { display: flex; flex-wrap: wrap; gap: 5px; }
  .chip { padding: 1px 8px; border-radius: 99px; background: var(--nw-header-background); font-size: 12px; }
  .chip.status { background: var(--nw-success-background); }
</style>
