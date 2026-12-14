<!-- Backlinks, broken links and unused attachments of the open note, styled for the right Inspector. -->
<script lang="ts">
  import { basename, type IndexedNote } from '@notwik/core';
  import AlertCircle from '@lucide/svelte/icons/alert-circle';
  import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import { t } from '../i18n';

  let { backlinks, broken, orphans, open }:
    { backlinks: IndexedNote[]; broken: string[]; orphans: string[]; open: (path: string, newTab?: boolean) => void } = $props();
</script>

<section class="links-panel" aria-label={t.linksAndAssets}>
  <div class="group">
    <strong class="heading">{t.backlinks(backlinks.length)}</strong>
    {#if backlinks.length}
      <ul>
        {#each backlinks as note (note.path)}
          <li>
            <button type="button" title={note.path} onclick={(e) => open(note.path, e.ctrlKey || e.metaKey)}
              onmousedown={(e) => { if (e.button === 1) e.preventDefault(); }}
              onauxclick={(e) => { if (e.button === 1) open(note.path, true); }}>
              <ArrowUpRight size={13} />
              <span class="link-title">{note.title}</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <span class="empty">{t.noBacklinks}</span>
    {/if}
  </div>

  {#if broken.length}
    <div class="group broken">
      <strong class="heading"><AlertCircle size={13} /> {t.brokenLinks(broken.length)}</strong>
      <ul>
        {#each broken as href (href)}
          <li><code>{href}</code></li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if orphans.length}
    <div class="group">
      <strong class="heading"><Paperclip size={13} /> {t.orphans(orphans.length)}</strong>
      <ul>
        {#each orphans as path (path)}
          <li><code title={path}>{basename(path)}</code></li>
        {/each}
      </ul>
    </div>
  {/if}
</section>

<style>
  .links-panel { display: flex; flex-direction: column; gap: 12px; padding: 10px 12px; font-size: 13px; }
  .group { display: flex; flex-direction: column; gap: 4px; }
  .heading { display: flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--nw-text); }
  .broken .heading { color: var(--nw-error); }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  button {
    display: flex; align-items: center; gap: 5px; width: 100%;
    border: 0; border-radius: var(--nw-radius-sm); background: none; padding: 4px 6px;
    color: var(--nw-link); cursor: pointer; font: inherit; text-align: left;
  }
  button:hover { background: var(--nw-hover); text-decoration: underline; }
  .link-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  code {
    display: block; padding: 3px 6px; border-radius: var(--nw-radius-sm);
    background: var(--nw-muted-background); font-family: var(--nw-font-mono); font-size: 12px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .broken code { color: var(--nw-error); }
  .empty { font-size: 12px; color: var(--nw-text-hint); }
</style>
