<!-- Application settings, one group per area; changes apply with Apply, actions (index rebuild) run at once. -->
<script lang="ts">
  import type { AppFolder, AppPaths, Autosave, McpSettings, SemanticInstallStatus, SemanticSettings, SemanticStatus, ServicesStatus } from './types';
  import type { ThemeState } from '../theme-files';
  import { LANGUAGES, t, type Language } from '../i18n';

  let { autosave, theme, semantic, semanticStatus, mcp, usageLogDefault, services, storedLanguage, save, cancel, reloadThemes, openThemesFolder, rebuildIndex, paths, openFolder, semanticInstall, installSemantic }: {
    autosave: Autosave;
    theme: ThemeState;
    semantic: SemanticSettings;
    mcp: McpSettings;
    usageLogDefault: string;
    services: ServicesStatus;
    semanticStatus: SemanticStatus;
    /** The language in the settings file (the shown one only changes after a restart). */
    storedLanguage: Language;
    save: (next: Autosave, theme: string, semantic: SemanticSettings, mcp: McpSettings, language: Language) => void;
    cancel: () => void;
    /** Re-reads the themes folder and the applied theme; the dialog stays open. */
    reloadThemes: () => void;
    openThemesFolder: () => void;
    /** Closes the dialog and rebuilds the note index; null without an open DocRoot. */
    rebuildIndex: (() => void) | null;
    /** The app folders (D62); null while not read. */
    paths: AppPaths | null;
    openFolder: (kind: AppFolder) => void;
    semanticInstall: SemanticInstallStatus;
    /** Runs the install script of the semantic search (T130). */
    installSemantic: () => void;
  } = $props();

  const FOLDERS: AppFolder[] = ['config', 'data', 'cache'];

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
  let semanticExe = $state(semantic.executable);
  // A finished install fills in the program path it reported.
  $effect(() => {
    if (semanticInstall.state === 'done') semanticExe = semanticInstall.detail;
  });
  const installText = $derived(
    semanticInstall.state === 'running' ? t.semanticInstalling(semanticInstall.detail)
      : semanticInstall.state === 'done' ? t.semanticInstalled(semanticInstall.detail)
        : semanticInstall.state === 'failed' ? t.semanticInstallFailed(semanticInstall.detail) : '',
  );
  // svelte-ignore state_referenced_locally
  let mcpOn = $state(mcp.enabled);
  // svelte-ignore state_referenced_locally
  let mcpPort = $state(mcp.port);
  // svelte-ignore state_referenced_locally
  let mcpWriteDir = $state(mcp.writeDir);
  // svelte-ignore state_referenced_locally
  let usageLog = $state(mcp.usageLog);
  // svelte-ignore state_referenced_locally
  let usageLogPath = $state(mcp.usageLogPath);

  /** What the user sees about a service: the app's own state when the process failed, else the connection state. */
  const semanticText = $derived(services.semantic.state === 'failed' && semanticOn ? services.semantic.detail : t.semanticStatus[semanticStatus]);
  const mcpText = $derived(
    !mcpOn ? t.mcpState.off
      : services.mcp.state === 'running' ? t.mcpRunning(mcp.port)
        : services.mcp.state === 'failed' ? services.mcp.detail : t.mcpState.starting,
  );

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

<dialog use:show aria-label={t.settings} oncancel={(e) => { e.preventDefault(); cancel(); }}>
  <!-- The number field's own limits keep the form from being sent with a value out of range. -->
  <form onsubmit={(e) => { e.preventDefault(); save({ enabled, seconds: enabled ? seconds : autosave.seconds }, themeName, { enabled: semanticOn, executable: semanticExe.trim() }, { enabled: mcpOn, port: mcpPort, writeDir: mcpWriteDir.trim() || '.', usageLog, usageLogPath: usageLogPath.trim() }, languageChoice); }}>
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
      <small class:bad={semanticOn && (services.semantic.state === 'failed' || semanticStatus === 'unreachable')} data-testid="semantic-status">{semanticText}</small>
      <label>{t.semanticExecutable} <input type="text" placeholder={t.semanticExecutableAuto} bind:value={semanticExe} /></label>
      <button type="button" title={t.semanticInstallHint} disabled={semanticInstall.state === 'running'} onclick={installSemantic}>{t.semanticInstall}</button>
      {#if installText}<small class:bad={semanticInstall.state === 'failed'} data-testid="semantic-install">{installText}</small>{/if}
    </fieldset>
    <fieldset>
      <legend>{t.mcpServer}</legend>
      <label><input type="checkbox" bind:checked={mcpOn} /> {t.mcpEnabled}</label>
      <label>{t.mcpPort} <input type="number" min="1024" max="65535" step="1" required disabled={!mcpOn} bind:value={mcpPort} /></label>
      <label>{t.mcpWriteDir} <input type="text" disabled={!mcpOn} placeholder="." bind:value={mcpWriteDir} /></label>
      <small>{t.mcpHint}</small>
      <label><input type="checkbox" disabled={!mcpOn} bind:checked={usageLog} /> {t.mcpUsageLog}</label>
      <label>{t.mcpUsageLogPath} <input type="text" disabled={!mcpOn || !usageLog} placeholder={usageLogDefault} bind:value={usageLogPath} /></label>
      <small class:bad={mcpOn && services.mcp.state === 'failed'} data-testid="mcp-status">{mcpText}</small>
    </fieldset>
    <fieldset>
      <legend>{t.noteIndex}</legend>
      <button type="button" title={t.rebuildIndexHint} disabled={!rebuildIndex} onclick={() => rebuildIndex?.()}>{t.rebuildIndex}</button>
    </fieldset>
    {#if paths}
      <fieldset data-testid="locations">
        <legend>{t.locations}</legend>
        {#each FOLDERS as kind (kind)}
          <span class="location">
            <span class="name">{t.locationNames[kind]}</span>
            <code title={paths[kind]}>{paths[kind]}</code>
            <button type="button" aria-label={`${t.openFolder}: ${t.locationNames[kind]}`} onclick={() => openFolder(kind)}>{t.openFolder}</button>
          </span>
        {/each}
        <small data-testid="location-source">{t.locationSources[paths.source]}</small>
      </fieldset>
    {/if}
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
  input[type='text'] { font: inherit; width: 100%; box-sizing: border-box; }
  select { font: inherit; }
  .row { display: flex; gap: 8px; }
  fieldset label { display: flex; flex-direction: column; gap: 2px; align-self: stretch; }
  fieldset label:has(input[type='checkbox']) { flex-direction: row; gap: 6px; }
  small.bad { color: var(--nw-error); }
  .location { display: grid; grid-template-columns: 9em minmax(0, 1fr) auto; align-items: center; gap: 8px; align-self: stretch; }
  .location code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: all; font-size: 12px; }
  .warnings { margin: 0; padding-left: 18px; color: var(--nw-error); font-size: 13px; max-height: 110px; overflow: auto; }
  div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
