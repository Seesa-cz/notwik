<!-- Application settings, one group per area; changes apply with Apply, actions (index rebuild) run at once.
     Left: the section names, a click scrolls the right panel to that section (T140). -->
<script lang="ts">
  import type { AppFolder, AppPaths, Autosave, McpSettings, SemanticInstallStatus, SemanticSettings, SemanticStatus, ServicesStatus } from './types';
  import type { ThemeState } from '../theme-files';
  import { LANGUAGES, t, type Language } from '../i18n';
  import { WEB } from '../platform';

  let { autosave, checkUpdates, theme, semantic, semanticStatus, mcp, usageLogDefault, services, storedLanguage, save, cancel, reloadThemes, openThemesFolder, rebuildIndex, paths, openFolder, semanticInstall, installSemantic, semanticExclude, pickFolder, mcpToken, chooseProgram }: {
    autosave: Autosave;
    /** Update check at startup (T169); the web version has none. */
    checkUpdates: boolean;
    theme: ThemeState;
    semantic: SemanticSettings;
    mcp: McpSettings;
    usageLogDefault: string;
    services: ServicesStatus;
    semanticStatus: SemanticStatus;
    /** The language in the settings file (the shown one only changes after a restart). */
    storedLanguage: Language;
    save: (next: Autosave, theme: string, semantic: SemanticSettings, mcp: McpSettings, language: Language, semanticExclude: string[], checkUpdates: boolean) => void;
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
    /** Folders of the open DocRoot left out of the semantic search (T141); null without an open DocRoot. */
    semanticExclude: string[] | null;
    /** Asks for a folder of the open DocRoot. */
    pickFolder: () => Promise<string | null>;
    /** The access token of the local MCP server (T202). */
    mcpToken: () => Promise<string>;
    /** Asks for the semantic search program in the system dialog (T203). */
    chooseProgram: () => Promise<string | null>;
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
  let updatesOn = $state(checkUpdates);
  // svelte-ignore state_referenced_locally
  let semanticOn = $state(semantic.enabled);
  // svelte-ignore state_referenced_locally
  let semanticExe = $state(semantic.executable);
  // A finished install fills in the program path it reported.
  $effect(() => {
    if (semanticInstall.state === 'done') semanticExe = semanticInstall.detail;
  });
  const pickProgram = async () => { semanticExe = (await chooseProgram()) ?? semanticExe; };
  const installText = $derived(
    semanticInstall.state === 'running' ? t.semanticInstalling(semanticInstall.detail)
      : semanticInstall.state === 'done' ? t.semanticInstalled(semanticInstall.detail)
        : semanticInstall.state === 'failed' ? t.semanticInstallFailed(semanticInstall.detail) : '',
  );
  // svelte-ignore state_referenced_locally
  let excluded = $state<string[]>([...(semanticExclude ?? [])]);

  async function addExcluded() {
    const folder = await pickFolder();
    if (folder && !excluded.some((f) => f.toLowerCase() === folder.toLowerCase())) excluded = [...excluded, folder].sort();
  }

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

  // svelte-ignore state_referenced_locally
  let requireToken = $state(mcp.requireToken);
  let token = $state('');
  let tokenNote = $state('');
  // Read ahead: the webview allows writing to the clipboard only right after the click.
  $effect(() => {
    if (requireToken && !token) void mcpToken().then((text) => (token = text)).catch((e: unknown) => (tokenNote = String(e)));
  });
  const copyToken = () => navigator.clipboard.writeText(token).then(() => (tokenNote = t.tokenCopied), (e: unknown) => (tokenNote = String(e)));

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

  /** The sections in their order; Locations only once the folders are read. */
  const sections = $derived([
    { id: 'saving', name: t.saving },
    { id: 'language', name: t.language },
    { id: 'appearance', name: t.appearance },
    { id: 'semantic', name: t.semanticSearch },
    // The web version has MCP always on; its access tokens are in the user menu of the header.
    ...(WEB ? [] : [{ id: 'mcp', name: t.mcpServer }]),
    { id: 'index', name: t.noteIndex },
    ...(WEB ? [] : [{ id: 'updates', name: t.updates }]),
    ...(paths ? [{ id: 'locations', name: t.locations }] : []),
  ]);
  let content: HTMLElement | undefined = $state();
  let active = $state('saving');
  /** The section picked in the list; it stays marked until the user scrolls by hand (short last sections never reach the top). */
  let picked: string | null = null;

  function pick(id: string) {
    picked = id;
    active = id;
    content?.querySelector(`[data-section="${id}"]`)?.scrollIntoView({ block: 'start' });
  }

  /** Marks the last section whose top has passed the top of the panel. */
  function spy() {
    if (!content || picked) return;
    const top = content.getBoundingClientRect().top + 8;
    let current = sections[0].id;
    for (const s of sections) {
      const el = content.querySelector(`[data-section="${s.id}"]`);
      if (el && el.getBoundingClientRect().top <= top) current = s.id;
    }
    active = current;
  }

  function manual() {
    picked = null;
  }
</script>

<dialog use:show aria-label={t.settings} oncancel={(e) => { e.preventDefault(); cancel(); }}>
  <!-- The number field's own limits keep the form from being sent with a value out of range. -->
  <form onsubmit={(e) => { e.preventDefault(); save({ enabled, seconds: enabled ? seconds : autosave.seconds }, themeName, { enabled: semanticOn, executable: semanticExe }, { enabled: mcpOn, port: mcpPort, writeDir: mcpWriteDir.trim() || '.', usageLog, usageLogPath: usageLogPath.trim(), requireToken }, languageChoice, semanticExclude ? excluded : [], updatesOn); }}>
    <h2>{t.settings}</h2>
    <nav aria-label={t.settingsSections}>
      {#each sections as s (s.id)}
        <button type="button" aria-current={active === s.id ? 'true' : undefined} onclick={() => pick(s.id)}>{s.name}</button>
      {/each}
    </nav>
    <section class="content" bind:this={content} onscroll={spy} onwheel={manual} onpointerdown={manual} onkeydown={manual} role="presentation">
    <fieldset data-section="saving">
      <legend>{t.saving}</legend>
      <label><input type="checkbox" bind:checked={enabled} /> {t.autosave}</label>
      <label>{t.autosaveDelay} <input type="number" min="1" max="600" step="1" required disabled={!enabled} bind:value={seconds} /></label>
    </fieldset>
    <fieldset data-section="language">
      <legend>{t.language}</legend>
      <label>{t.language}
        <select bind:value={languageChoice}>
          {#each LANGUAGES as code (code)}<option value={code}>{code === 'cs' ? 'Čeština' : 'English'}</option>{/each}
        </select>
      </label>
      <small>{t.languageHint}</small>
    </fieldset>
    <fieldset data-section="appearance">
      <legend>{t.appearance}</legend>
      <label>{t.theme}
        <select bind:value={themeName}>
          {#each theme.names as name (name)}<option value={name}>{name}</option>{/each}
        </select>
      </label>
      <span class="row">
        {#if !WEB}<button type="button" title={t.openThemesFolderHint} onclick={openThemesFolder}>{t.openThemesFolder}</button>{/if}
        <button type="button" title={t.reloadThemesHint} onclick={reloadThemes}>{t.reloadThemes}</button>
      </span>
      {#if theme.warnings.length}
        <ul class="warnings">{#each theme.warnings as w}<li>{t.themeWarning(w)}</li>{/each}</ul>
      {/if}
    </fieldset>
    <fieldset data-section="semantic">
      <legend>{t.semanticSearch}</legend>
      <!-- In the web version the server runs the service; only its state is shown. -->
      {#if !WEB}<label><input type="checkbox" bind:checked={semanticOn} /> {t.semanticEnabled}</label>{/if}
      <small class:bad={semanticOn && (services.semantic.state === 'failed' || semanticStatus === 'unreachable')} data-testid="semantic-status">{semanticText}</small>
      {#if !WEB}
        <label>{t.semanticExecutable} <input type="text" readonly placeholder={t.semanticExecutableAuto} value={semanticExe} /></label>
        <span class="row">
          <button type="button" onclick={() => void pickProgram()}>{t.semanticExecutableChoose}</button>
          <button type="button" disabled={!semanticExe} onclick={() => (semanticExe = '')}>{t.semanticExecutableClear}</button>
        </span>
        <button type="button" title={t.semanticInstallHint} disabled={semanticInstall.state === 'running'} onclick={installSemantic}>{t.semanticInstall}</button>
        {#if installText}<small class:bad={semanticInstall.state === 'failed'} data-testid="semantic-install">{installText}</small>{/if}
      {/if}
      {#if semanticExclude}
        <div class="excluded" role="group" aria-label={t.semanticExcluded} data-testid="semantic-excluded">
          <span>{t.semanticExcluded}</span>
          {#each excluded as folder (folder)}
            <span class="folder">
              <code title={folder}>{folder}</code>
              <button type="button" aria-label={`${t.semanticExcludeRemove}: ${folder}`} onclick={() => (excluded = excluded.filter((f) => f !== folder))}>{t.semanticExcludeRemove}</button>
            </span>
          {:else}
            <small>{t.semanticExcludedNone}</small>
          {/each}
          <button type="button" class="add" onclick={() => void addExcluded()}>{t.semanticExcludeAdd}</button>
          <small>{t.semanticExcludedHint}</small>
        </div>
      {/if}
    </fieldset>
    {#if !WEB}
    <fieldset data-section="mcp">
      <legend>{t.mcpServer}</legend>
      <label><input type="checkbox" bind:checked={mcpOn} /> {t.mcpEnabled}</label>
      <label>{t.mcpPort} <input type="number" min="1024" max="65535" step="1" required disabled={!mcpOn} bind:value={mcpPort} /></label>
      <label>{t.mcpWriteDir} <input type="text" disabled={!mcpOn} placeholder="." bind:value={mcpWriteDir} /></label>
      <small>{t.mcpHint}</small>
      <label><input type="checkbox" disabled={!mcpOn} bind:checked={usageLog} /> {t.mcpUsageLog}</label>
      <label>{t.mcpUsageLogPath} <input type="text" disabled={!mcpOn || !usageLog} placeholder={usageLogDefault} bind:value={usageLogPath} /></label>
      <label><input type="checkbox" disabled={!mcpOn} bind:checked={requireToken} /> {t.mcpRequireToken}</label>
      {#if requireToken}
        <small>{t.mcpTokenHint}</small>
        <span class="row">
          <button type="button" disabled={!mcpOn || !token} onclick={() => void copyToken()}>{t.mcpTokenCopy}</button>
          {#if tokenNote}<small role="status">{tokenNote}</small>{/if}
        </span>
      {/if}
      <small class:bad={mcpOn && services.mcp.state === 'failed'} data-testid="mcp-status">{mcpText}</small>
    </fieldset>
    {/if}
    <fieldset data-section="index">
      <legend>{t.noteIndex}</legend>
      <button type="button" title={t.rebuildIndexHint} disabled={!rebuildIndex} onclick={() => rebuildIndex?.()}>{t.rebuildIndex}</button>
    </fieldset>
    {#if !WEB}
      <fieldset data-section="updates">
        <legend>{t.updates}</legend>
        <label><input type="checkbox" bind:checked={updatesOn} /> {t.checkUpdates}</label>
        <small>{t.checkUpdatesHint}</small>
      </fieldset>
    {/if}
    {#if paths}
      <fieldset data-testid="locations" data-section="locations">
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
    </section>
    <div class="actions">
      <button type="button" class="nw-btn" onclick={cancel}>{t.cancel}</button>
      <button type="submit" class="nw-btn nw-btn-primary">{t.apply}</button>
    </div>
  </form>
</dialog>

<style>
  /* Fixed size: switching sections does not resize the dialog; the right panel scrolls. */
  dialog { border: 1px solid var(--nw-border-strong); border-radius: 6px; padding: 16px; width: min(760px, 92vw); height: min(560px, 86vh); box-sizing: border-box; }
  form { display: grid; grid-template-columns: 13em minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; column-gap: 12px; height: 100%; }
  h2 { grid-column: 1 / -1; margin: 0 0 12px; font-size: 16px; }
  nav { display: flex; flex-direction: column; gap: 2px; overflow-y: auto; border-right: 1px solid var(--nw-border); padding-right: 8px; }
  nav button { text-align: left; font: inherit; padding: 5px 8px; border: none; border-radius: 4px; background: none; color: inherit; cursor: pointer; }
  nav button:hover { background: var(--nw-hover); }
  nav button[aria-current='true'] { background: var(--nw-selected); color: var(--nw-accent); }
  .content { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; padding-right: 4px; }
  fieldset { flex: none; display: flex; align-items: flex-start; flex-direction: column; gap: 8px; border: 1px solid var(--nw-border); border-radius: 6px; }
  input[type='number'] { width: 70px; font: inherit; }
  input[type='text'] { font: inherit; width: 100%; box-sizing: border-box; }
  select { font: inherit; }
  .row { display: flex; gap: 8px; }
  fieldset label { display: flex; flex-direction: column; gap: 2px; align-self: stretch; }
  fieldset label:has(input[type='checkbox']) { flex-direction: row; gap: 6px; }
  small.bad { color: var(--nw-error); }
  .location { display: grid; grid-template-columns: 9em minmax(0, 1fr) auto; align-items: center; gap: 8px; align-self: stretch; }
  .location code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: all; font-size: 12px; }
  .excluded { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; align-self: stretch; }
  .excluded .folder { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; align-self: stretch; }
  .excluded code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
  .warnings { margin: 0; padding-left: 18px; color: var(--nw-error); font-size: 13px; max-height: 110px; overflow: auto; }
  .actions { grid-column: 1 / -1; display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
