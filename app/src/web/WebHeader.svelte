<!-- Header of the web version (T126): app name in the middle, the signed-in portal user on the right. The user menu creates and
     deletes the MCP access tokens of that user and logs out through netdock-portal. The server's NOTWIK_HEADER_THEME (T159) picks
     the colours of the header and its menu: 'app' follows the app theme, 'custom' uses the netdock-portal colours. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { dateLocale, t } from '../i18n';
  import { signedOut } from './shim';

  interface TokenInfo { id: string; name: string; created: string; expires: string | null; readOnly?: boolean; lastUsed?: string }

  let user = $state('');
  let role = $state('');
  let headerTheme = $state('app');
  let open = $state(false);
  let tokens = $state<TokenInfo[]>([]);
  let days = $state<(number | null)[]>([]);
  let problem = $state('');
  /** The create dialog: its form, then the new token (shown once). */
  let creating = $state(false);
  let name = $state('');
  let validity = $state('90');
  let readOnly = $state(false);
  let created = $state<string | null>(null);
  let copied = $state(false);

  const HEADERS = { 'x-requested-with': 'notwik', 'content-type': 'application/json' };

  async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
    const r = await fetch(path, { ...init, headers: { ...HEADERS, ...(init.headers ?? {}) } });
    if (signedOut(r)) throw new Error('signed out');
    if (!r.ok) throw new Error((await r.text()) || `HTTP ${r.status}`);
    return (await r.json()) as T;
  }

  async function loadTokens() {
    const answer = await api<{ tokens: TokenInfo[]; days: (number | null)[] }>('/api/tokens');
    tokens = answer.tokens;
    days = answer.days;
  }

  onMount(() => {
    void api<{ user: string; role: string; headerTheme?: string }>('/api/me').then((me) => { user = me.user; role = me.role; headerTheme = me.headerTheme ?? 'app'; }).catch((e) => (problem = String(e)));
  });

  function toggle() {
    open = !open;
    if (open) void loadTokens().catch((e) => (problem = errorText(e)));
  }

  const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const date = (iso: string) => new Date(iso).toLocaleDateString(dateLocale(), { dateStyle: 'medium' });
  const expired = (token: TokenInfo) => token.expires !== null && Date.parse(token.expires) <= Date.now();

  function startCreate() {
    open = false;
    name = '';
    validity = '90';
    readOnly = false;
    created = null;
    copied = false;
    problem = '';
    creating = true;
  }

  async function create(e: SubmitEvent) {
    e.preventDefault();
    try {
      const answer = await api<TokenInfo & { token: string }>('/api/tokens', {
        method: 'POST', body: JSON.stringify({ name, days: validity === 'none' ? null : Number(validity), readOnly }),
      });
      created = answer.token;
      problem = '';
    } catch (err) {
      problem = errorText(err);
    }
  }

  async function copy() {
    if (!created) return;
    await navigator.clipboard.writeText(created);
    copied = true;
  }

  async function remove(token: TokenInfo) {
    if (!window.confirm(t.tokenDeleteConfirm(token.name))) return;
    try {
      await api(`/api/tokens/${encodeURIComponent(token.id)}`, { method: 'DELETE' });
      await loadTokens();
    } catch (err) {
      problem = errorText(err);
    }
  }

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
    dialog.querySelector('input')?.focus();
  }
</script>

<svelte:window onclick={(e) => { if (open && !(e.target as Element).closest('.user')) open = false; }} />

<header class="web-header" class:custom={headerTheme === 'custom'}>
  <span></span>
  <span class="title">notwik</span>
  <span class="user">
    <button type="button" class="who" aria-haspopup="menu" aria-expanded={open} title={t.role(role)} onclick={toggle}>{user || '…'} ▾</button>
    {#if open}
      <div class="menu" role="menu" aria-label={t.userMenu}>
        <button type="button" role="menuitem" onclick={startCreate}>{t.tokenCreate}</button>
        <div class="tokens" role="group" aria-label={t.tokens}>
          <span class="heading">{t.tokens}</span>
          {#each tokens as token (token.id)}
            <span class="token" class:expired={expired(token)}>
              <span class="name">{token.name}</span>
              <small>
                {expired(token) ? t.tokenExpired : token.expires ? t.tokenExpires(date(token.expires)) : t.tokenNoExpiry}{token.readOnly ? `, ${t.tokenReadOnly}` : ''}<br />
                {token.lastUsed ? t.tokenLastUsed(date(token.lastUsed)) : t.tokenNeverUsed}
              </small>
              <button type="button" aria-label={t.tokenDeleteNamed(token.name)} title={t.tokenDelete} onclick={() => void remove(token)}>×</button>
            </span>
          {:else}
            <small class="none">{t.tokensNone}</small>
          {/each}
        </div>
        {#if problem}<small class="bad">{problem}</small>{/if}
        <a role="menuitem" href="/_auth/logout">{t.logout}</a>
      </div>
    {/if}
  </span>
</header>

{#if creating}
  <dialog use:show oncancel={(e) => { e.preventDefault(); creating = false; }} aria-label={t.tokenCreate}>
    {#if created === null}
      <form onsubmit={create}>
        <label>{t.tokenName} <input type="text" required maxlength="100" bind:value={name} /></label>
        <label>{t.tokenValidity}
          <select bind:value={validity}>
            {#each days as d (d)}<option value={d === null ? 'none' : String(d)}>{d === null ? t.tokenForever : t.tokenDays(d)}</option>{/each}
          </select>
        </label>
        <label class="check"><input type="checkbox" bind:checked={readOnly} /> {t.tokenReadOnlyChoice}</label>
        {#if problem}<small class="bad">{problem}</small>{/if}
        <div class="buttons">
          <button type="button" onclick={() => (creating = false)}>{t.cancel}</button>
          <button type="submit">{t.create}</button>
        </div>
      </form>
    {:else}
      <div class="created">
        <p>{t.tokenCreated}</p>
        <code data-testid="new-token">{created}</code>
        <small>{t.tokenMcpHint(`${location.origin}/mcp`)}</small>
        <div class="buttons">
          <button type="button" onclick={() => void copy()}>{copied ? t.tokenCopied : t.tokenCopy}</button>
          <button type="button" onclick={() => (creating = false)}>{t.close}</button>
        </div>
      </div>
    {/if}
  </dialog>
{/if}

<style>
  .web-header {
    display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 34px; padding: 0 10px;
    border-bottom: 1px solid var(--nw-border); background: var(--nw-header-background); flex: none;
  }
  /* netdock-portal colours (portal-auth/templates): bg #1a1a2e, card #16213e, line #0f3460, accent #e94560, text #e0e0e0, muted #8892b0. */
  .web-header.custom {
    --nw-header-background: #16213e; --nw-background: #16213e; --nw-border: #0f3460; --nw-border-strong: #0f3460; --nw-border-light: #0f3460;
    --nw-hover: #0f3460; --nw-text-muted: #8892b0; --nw-text-subtle: #8892b0; --nw-text-soft: #8892b0; --nw-error: #ff8fa0;
    --nw-shadow: rgb(0 0 0 / 0.5); color: #e0e0e0; color-scheme: dark;
  }
  .web-header.custom .title { color: #e94560; }
  .title { font-weight: 600; letter-spacing: 0.02em; }
  .user { justify-self: end; position: relative; }
  .who { border: 0; background: none; font: inherit; color: inherit; cursor: pointer; padding: 4px 6px; border-radius: 4px; }
  .who:hover, .who[aria-expanded='true'] { background: var(--nw-hover); }
  .menu {
    position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 300px; display: flex; flex-direction: column; gap: 2px;
    padding: 4px; background: var(--nw-background); border: 1px solid var(--nw-border-strong); border-radius: 4px; box-shadow: 0 4px 12px var(--nw-shadow);
  }
  .menu > button, .menu > a { text-align: left; padding: 6px 8px; border: 0; background: none; font: inherit; color: inherit; cursor: pointer; text-decoration: none; border-radius: 3px; }
  .menu > button:hover, .menu > a:hover { background: var(--nw-hover); }
  .tokens { display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; border-top: 1px solid var(--nw-border-light); border-bottom: 1px solid var(--nw-border-light); }
  .heading { color: var(--nw-text-muted); font-size: 12px; }
  .token { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; align-items: center; }
  .token .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .token small, .none { color: var(--nw-text-subtle); }
  .token.expired .name { text-decoration: line-through; }
  .token button { border: 0; background: none; cursor: pointer; font-size: 15px; color: var(--nw-text-soft); }
  .bad { color: var(--nw-error); padding: 0 8px; }
  dialog form, .created { display: flex; flex-direction: column; gap: 10px; min-width: 360px; }
  dialog label { display: flex; flex-direction: column; gap: 4px; }
  dialog label.check { flex-direction: row; gap: 6px; }
  code { padding: 6px; background: var(--nw-muted-background); word-break: break-all; user-select: all; }
  .buttons { display: flex; gap: 8px; justify-content: flex-end; }
</style>
