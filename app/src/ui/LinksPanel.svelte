<!-- Backlinks, broken links and unused attachments of the open note. -->
<script lang="ts">
  import { basename, type IndexedNote } from '@notwik/core';
  import { t } from '../i18n/cs';

  let { backlinks, broken, orphans, open }:
    { backlinks: IndexedNote[]; broken: string[]; orphans: string[]; open: (path: string, newTab?: boolean) => void } = $props();
</script>

<section>
  <div class="backlinks">
    <strong>{t.backlinks(backlinks.length)}</strong>
    {#each backlinks as note (note.path)}
      <button type="button" title={note.path} onclick={(e) => open(note.path, e.ctrlKey || e.metaKey)}
        onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
        onauxclick={(e) => { if (e.button === 1) open(note.path, true); }}>{note.title}</button>
    {/each}
  </div>
  {#if broken.length}
    <div class="broken">
      <strong>{t.brokenLinks(broken.length)}</strong>
      {#each broken as href (href)}<code>{href}</code>{/each}
    </div>
  {/if}
  {#if orphans.length}
    <div>
      <strong>{t.orphans(orphans.length)}</strong>
      {#each orphans as path (path)}<code title={path}>{basename(path)}</code>{/each}
    </div>
  {/if}
</section>

<style>
  section { border-top: 1px solid var(--nw-border); padding: 4px 8px; font-size: 13px; max-height: 110px; overflow: auto; }
  div { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 2px 0; }
  button { border: 0; background: none; padding: 0; color: var(--nw-link); cursor: pointer; font: inherit; text-decoration: underline; }
  .broken code { color: var(--nw-error); }
</style>
