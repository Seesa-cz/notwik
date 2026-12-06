<!-- Application settings, one group per area; changes apply with Apply, actions (index rebuild) run at once. -->
<script lang="ts">
  import type { Autosave, SemanticSettings, SemanticStatus } from './types';
  import type { ThemeState } from '../theme-files';
  import { LANGUAGES, t, type Language } from '../i18n';

  let { autosave, theme, semantic, semanticStatus, storedLanguage, save, cancel, reloadThemes, openThemesFolder, rebuildIndex }: {
    autosave: Autosave;
    theme: ThemeState;
    semantic: SemanticSettings;
    semanticStatus: SemanticStatus;
    /** The language in the settings file (the shown one only changes after a restart). */
    storedLanguage: Language;
    save: (next: Autosave, theme: string, semantic: SemanticSettings, language: Language) => void;
    cancel: () => void;
    /** Re-reads the themes folder and the applied theme; the dialog stays open. */
    reloadThemes: () => void;
    openThemesFolder: () => void;
    /** Closes the dialog and rebuilds the note index; null without an open DocRoot. */
    rebuildIndex: (() => void) | null;
  } = $props();

  // The dialog is recreated on every opening, so the initial values are enough.
  // svelte-ignore state_referenced_locally
  let enabled = $state(autosave.enabled);
  // svelte-ignore state_referenced_locally
  let seconds = $state(autosave.seconds);
  // svelte-ignore state_referenced_locally
  let themeName = $state(theme.name);
  // svelte-ignore state_referenced_locally
  let languageChoice = $state<Language>(storedLanguage);
  // svelte-ignore state_referenced_locally
  let semanticOn = $state(semantic.enabled);
  // svelte-ignore state_referenced_locally
  let semanticUrl = $state(semantic.url);
  // svelte-ignore state_referenced_locally
  let semanticToken = $state(semantic.token);

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

<dialog use:show aria-label={t.settings} oncancel={(e) => { e.preventDefault(); cancel(); }}>
  <!-- The number field's own limits keep the form from being sent with a value out of range. -->
  <form onsubmit={(e) => { e.preventDefault(); save({ enabled, seconds: enabled ? seconds : autosave.seconds }, themeName, { enabled: semanticOn, url: semanticUrl.trim(), token: semanticToken.trim() }, languageChoice); }}>
    <h2>{t.settings}</h2>
    <fieldset>
      <legend>{t.saving}</legend>
      <label><input type="checkbox" bind:checked={enabled} /> {t.autosave}</label>
      <label>{t.autosaveDelay} <input type="number" min="1" max="600" step="1" required disabled={!enabled} bind:value={seconds} /></label>
    </fieldset>
    <fieldset>
      <legend>{t.language}</legend>
      <label>{t.language}
        <select bind:value={languageChoice}>
          {#each LANGUAGES as code (code)}<option value={code}>{code === 'cs' ? 'Čeština' : 'English'}</option>{/each}
        </select>
      </label>
      <small>{t.languageHint}</small>
    </fieldset>
    <fieldset>
      <legend>{t.appearance}</legend>
      <label>{t.theme}
        <select bind:value={themeName}>
          {#each theme.names as name (name)}<option value={name}>{name}</option>{/each}
        </select>
      </label>
      <span class="row">
        <button type="button" title={t.openThemesFolderHint} onclick={openThemesFolder}>{t.openThemesFolder}</button>
        <button type="button" title={t.reloadThemesHint} onclick={reloadThemes}>{t.reloadThemes}</button>
      </span>
      {#if theme.warnings.length}
        <ul class="warnings">{#each theme.warnings as w}<li>{t.themeWarning(w)}</li>{/each}</ul>
      {/if}
    </fieldset>
    <fieldset>
      <legend>{t.semanticSearch}</legend>
      <label><input type="checkbox" bind:checked={semanticOn} /> {t.semanticEnabled}</label>
      <label>{t.semanticUrl} <input type="url" disabled={!semanticOn} bind:value={semanticUrl} /></label>
      <label>{t.semanticToken} <input type="password" autocomplete="off" disabled={!semanticOn} bind:value={semanticToken} /></label>
      <small class:bad={semanticStatus === 'unreachable'} data-testid="semantic-status">{t.semanticStatus[semanticStatus]}</small>
    </fieldset>
    <fieldset>
      <legend>{t.noteIndex}</legend>
      <button type="button" title={t.rebuildIndexHint} disabled={!rebuildIndex} onclick={() => rebuildIndex?.()}>{t.rebuildIndex}</button>
    </fieldset>
    <div>
      <button type="button" onclick={cancel}>{t.cancel}</button>
      <button type="submit">{t.apply}</button>
    </div>
  </form>
</dialog>

<style>
  dialog { border: 1px solid var(--nw-border-strong); border-radius: 6px; padding: 16px; min-width: 360px; }
  h2 { margin: 0 0 12px; font-size: 16px; }
  fieldset { display: flex; align-items: flex-start; flex-direction: column; gap: 8px; border: 1px solid var(--nw-border); border-radius: 6px; }
  input[type='number'] { width: 70px; font: inherit; }
  select { font: inherit; }
  .row { display: flex; gap: 8px; }
  input[type='url'], input[type='password'] { font: inherit; width: 100%; box-sizing: border-box; }
  fieldset label { display: flex; flex-direction: column; gap: 2px; align-self: stretch; }
  fieldset label:has(input[type='checkbox']) { flex-direction: row; gap: 6px; }
  small.bad { color: var(--nw-error); }
  .warnings { margin: 0; padding-left: 18px; color: var(--nw-error); font-size: 13px; max-height: 110px; overflow: auto; }
  div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
