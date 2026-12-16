<script lang="ts">
  // Content of the Trash dialog (T150, T153): the deletions of MCP and the web version in .notwik-trash with size, restore and delete.
  import type { TrashItem } from '@notwik/core';
  import { dateLocale, errorText, t } from '../i18n';
  import { WEB } from '../platform';
  import type { TrashActions } from '../trash-actions';

  let { trash }: { trash: TrashActions } = $props();

  let items = $state<TrashItem[] | null>(null);
  let selected = $state(new Set<string>());
  /** The last checkbox clicked: Shift+click selects the range from it. */
  let anchor: string | null = null;
  /** What waits for the inline confirmation. */
  let confirming = $state<'selected' | 'all' | null>(null);
  let message = $state('');
  let failed = $state(false);
  let busy = $state(false);

  const total = $derived(items?.reduce((sum, i) => sum + i.size, 0) ?? 0);
  const chosen = $derived(items?.filter((i) => selected.has(i.id)) ?? []);
  const allChecked = $derived(!!items?.length && chosen.length === items.length);

  async function load() {
    try {
      items = await trash.list();
      selected = new Set([...selected].filter((id) => items!.some((i) => i.id === id)));
    } catch (e) {
      items = [];
      show(errorText(e), true);
    }
  }
  void load();

  function show(text: string, bad = false) {
    message = text;
    failed = bad;
  }

  const intFormat = $derived(new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 0 }));
  const decFormat = $derived(new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 1 }));

  function size(bytes: number): string {
    const units = ['B', 'kB', 'MB', 'GB'];
    let n = bytes;
    let u = 0;
    while (n >= 1024 && u < units.length - 1) { n /= 1024; u++; }
    return `${(u ? decFormat : intFormat).format(n)} ${units[u]}`;
  }

  const when = (iso: string) => (iso ? new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '');

  function toggle(item: TrashItem, event: MouseEvent) {
    const next = new Set(selected);
    const on = !next.has(item.id);
    const list = items ?? [];
    const from = anchor ? list.findIndex((i) => i.id === anchor) : -1;
    if (event.shiftKey && from >= 0) {
      const to = list.findIndex((i) => i.id === item.id);
      for (const i of list.slice(Math.min(from, to), Math.max(from, to) + 1)) on ? next.add(i.id) : next.delete(i.id);
    } else {
      on ? next.add(item.id) : next.delete(item.id);
    }
    anchor = item.id;
    selected = next;
    confirming = null;
  }

  function toggleAll() {
    selected = allChecked ? new Set() : new Set(items?.map((i) => i.id));
    confirming = null;
  }

  async function act(work: () => Promise<string>) {
    busy = true;
    confirming = null;
    try {
      show(await work());
      selected = new Set();
    } catch (e) {
      show(errorText(e), true);
    } finally {
      busy = false;
      await load();
    }
  }

  const restore = () => act(async () => {
    const paths = await trash.restore(chosen);
    return t.trashRestored(paths);
  });
  const purge = (which: 'selected' | 'all') => act(async () => {
    const count = which === 'all' ? items?.length ?? 0 : chosen.length;
    await trash.purge(which === 'all' ? 'all' : chosen.map((i) => i.id));
    return t.trashPurged(count);
  });
</script>

<div class="trash" data-testid="trash">
  {#if items === null}
    <small>{t.trashLoading}</small>
  {:else if !items.length}
    <small data-testid="trash-summary">{t.trashEmpty}</small>
  {:else}
    <small data-testid="trash-summary">{t.trashSummary(items.length, size(total))}</small>
    <div class="list" role="group" aria-label={t.trash}>
      <label class="head">
        <input type="checkbox" checked={allChecked} indeterminate={!!chosen.length && !allChecked} onclick={toggleAll} aria-label={t.trashSelectAll} />
        <span>{t.trashSelectAll}</span>
      </label>
      {#each items as item (item.id)}
        <label class="item" title={item.by ? t.trashDeletedBy(item.by) : undefined}>
          <input type="checkbox" checked={selected.has(item.id)} onclick={(e) => toggle(item, e)} aria-label={item.path} />
          <code>{item.path}{item.kind === 'dir' ? '/' : ''}</code>
          <span class="when">{when(item.deleted)}</span>
          <span class="size">{size(item.size)}</span>
        </label>
      {/each}
    </div>
    <span class="row">
      <button type="button" disabled={busy || !chosen.length} onclick={() => void restore()}>{t.trashRestore(chosen.length)}</button>
      <button type="button" disabled={busy || !chosen.length} onclick={() => (confirming = 'selected')}>{t.trashDelete(chosen.length)}</button>
      <button type="button" disabled={busy} onclick={() => (confirming = 'all')}>{t.trashEmptyAll}</button>
    </span>
    {#if confirming}
      <span class="confirm" role="alert">
        <span>{t.trashConfirm(confirming === 'all' ? items.length : chosen.length)}</span>
        <button type="button" class="danger" onclick={() => void purge(confirming!)}>{t.trashConfirmYes}</button>
        <button type="button" onclick={() => (confirming = null)}>{t.trashConfirmNo}</button>
      </span>
    {/if}
  {/if}
  {#if message}<small class:bad={failed} data-testid="trash-message">{message}</small>{/if}
  <small>{WEB ? t.trashHintWeb : t.trashHintDesktop}</small>
</div>

<style>
  .trash { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; align-self: stretch; }
  .list { display: flex; flex-direction: column; align-self: stretch; max-height: 50vh; overflow-y: auto; border: 1px solid var(--nw-border); border-radius: 4px; }
  .list label { display: grid; grid-template-columns: auto minmax(0, 1fr) auto 5.5em; align-items: center; gap: 8px; padding: 3px 6px; cursor: pointer; }
  .list label:hover { background: var(--nw-hover); }
  .list .head { grid-template-columns: auto 1fr; border-bottom: 1px solid var(--nw-border); }
  code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
  .when, .size { font-size: 12px; white-space: nowrap; }
  .size { text-align: right; }
  .row, .confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .danger { color: var(--nw-error); }
  small.bad { color: var(--nw-error); }
</style>
