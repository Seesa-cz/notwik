<!-- Main window: Activity Rail + Sidebar (search, tree), tabs with one or two notes side by side,
     compact document header, Right Inspector (properties + links), Quick Open (Ctrl+P), dialogs. -->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import './theme';
  import './app.css';
  import { startTheme, reloadTheme, chooseTheme, openThemesFolder } from './theme-files';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { convertFileSrc, invoke } from '@tauri-apps/api/core';
  import ChevronsDownUp from '@lucide/svelte/icons/chevrons-down-up';
  import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
  import FilePlus from '@lucide/svelte/icons/file-plus';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Save from '@lucide/svelte/icons/save';
  import Trash from '@lucide/svelte/icons/trash';
  import { dirname, isHiddenName, noteStem, searchNotes } from '@notwik/core';
  import { errorText, isLanguage, language, t, type Language } from './i18n';
  import { AppState, noteNode } from './app-state.svelte';
  import { Dialogs } from './dialogs.svelte';
  import { DocRoot } from './doc-root';
  import { Editors } from './editors';
  import { FileOps, filterFolders, folderLabel } from './file-ops';
  import { Menus } from './menus';
  import { Queue } from './queue';
  import { Saving } from './saving';
  import { Semantic } from './semantic';
  import { ServiceControl, openAppFolder } from './services';
  import { Tabs } from './tabs';
  import { trashActions } from './trash-actions';
  import ContextMenu from './ui/ContextMenu.svelte';
  import Dialog from './ui/Dialog.svelte';
  import EditorArea from './ui/EditorArea.svelte';
  import InspectorPanel from './ui/InspectorPanel.svelte';
  import LinksPanel from './ui/LinksPanel.svelte';
  import PropertiesPanel from './ui/PropertiesPanel.svelte';
  import SearchPanel from './ui/SearchPanel.svelte';
  import Navigation from './ui/Navigation.svelte';
  import TabBar from './ui/TabBar.svelte';
  import type { Autosave, McpSettings, NavigationState, SemanticSettings, TagSort } from './ui/types';
  import TreePanel from './ui/TreePanel.svelte';
  import { WEB } from './platform';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { version as appVersion } from '../package.json';
  import { newerRelease } from './update-check';

  const app = new AppState();
  const dialogs = new Dialogs();
  const queue = new Queue(app.report, () => { tabs.dropClosed(); app.sync(); tabs.storeTabs(); });
  const docRootUrl = convertFileSrc('', 'docroot');
  const tabs: Tabs = new Tabs(app, queue, { releaseCurrent: () => saving.releaseCurrent(), leave: (which) => saving.leave(which) }, docRootUrl);
  const saving: Saving = new Saving(app, dialogs, queue, tabs, () => docRoot.refresh());
  const docRoot = new DocRoot(app, queue, tabs, saving);
  const semantic = new Semantic(app);
  const services = new ServiceControl(app);
  docRoot.onRefreshed = semantic.syncSoon;

  // The state of the services is read when the settings open, so a start that failed since the last look shows.
  $effect(() => { if (dialogs.settingsOpen) void services.refresh().catch(app.report); });

  // Searching by meaning asks the service shortly after typing stops.
  $effect(() => {
    const query = app.query.trim();
    void app.tagFilter;
    void app.tagMode;
    if (!app.semantic.enabled || !app.semanticMode || !query) { app.semanticHits = null; return; }
    const timer = setTimeout(() => void semantic.search(query).then((hits) => (app.semanticHits = hits)), 300);
    return () => clearTimeout(timer);
  });
  const fileOps = new FileOps(app, dialogs, queue, tabs, saving, docRoot);
  const editors = new Editors(app, dialogs, queue, tabs, saving, docRoot, { onKey: (e) => onKey(e), focusSearch: () => focusSearch() });
  const menus = new Menus(app, dialogs, tabs, docRoot, fileOps, editors.showNote);

  let ready = $state(false);
  let propertiesOpen = $state(true);
  let inspectorOpen = $state(window.innerWidth >= 1024);
  let tagSort = $state<TagSort>('name');
  let navigation = $state.raw<NavigationState>({ width: 280, collapsed: false });
  let navigationPanel = $state<Navigation>();
  let treePanel = $state<TreePanel>();

  const docRootName = $derived(app.docRoot ? (app.docRoot.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || app.docRoot) : '');
  const openDir = $derived(app.openPath ? dirname(app.openPath) : '');
  const openTitle = $derived(app.openPath ? noteStem(app.openPath) : '');

  function changeNavigation(next: NavigationState) {
    navigation = next;
    void invoke('settings_set_navigation', { ...next }).catch((e) => (app.message = errorText(e)));
  }

  function changeTagSort(next: TagSort) {
    tagSort = next;
    void invoke('settings_set_tag_sort', { sort: next }).catch((e) => (app.message = errorText(e)));
  }

  async function focusSearch() {
    // A hidden field cannot take the focus.
    navigationPanel?.show();
    await tick();
    const input = document.querySelector<HTMLInputElement>('#search');
    input?.focus();
    input?.select();
  }

  function openQuickOpen() {
    if (!app.docRoot || dialogs.anyOpen) return;
    dialogs.quickOpen = true;
  }

  function toggleSplit() {
    if (app.sideId !== null) {
      tabs.closeSide();
      return;
    }
    const other = app.tabs.find((tab) => tab.id !== app.activeId);
    if (other) void tabs.openRight(other);
  }

  function openRightById(id: number) {
    const tab = app.tabById(id);
    if (tab) void tabs.openRight(tab);
  }

  function onKey(e: KeyboardEvent) {
    if (dialogs.anyOpen || !(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (e.shiftKey && key === 'f') void focusSearch();
    else if (key === 'p' && !e.shiftKey) openQuickOpen();
    else if (key === 's') saving.save();
    else if (key === 'w' && app.currentId !== null) void tabs.closeTab(app.currentId);
    else if (key === 'tab') tabs.cycleTab(e.shiftKey ? -1 : 1);
    else return;
    e.preventDefault();
  }

  function applySettings(next: Autosave, theme: string, semanticSettings: SemanticSettings, mcpSettings: McpSettings, languageChoice: Language, semanticExclude: string[], checkUpdates: boolean) {
    if (checkUpdates !== app.checkUpdates) {
      void invoke('settings_set_check_updates', { enabled: checkUpdates }).then(() => (app.checkUpdates = checkUpdates)).catch(app.report);
    }
    if (languageChoice !== app.storedLanguage) {
      void invoke('settings_set_language', { language: languageChoice }).then(() => {
        app.storedLanguage = languageChoice;
        return offerRestart();
      }).catch(app.report);
    }
    void saving.applySettings(next);
    // The MCP server takes the semantic token when that service is on, so the semantic switch is saved first.
    const added = semanticExclude.filter((f) => !app.semanticExclude.includes(f));
    const removed = app.semanticExclude.filter((f) => !semanticExclude.includes(f));
    if (added.length) void fileOps.setSemanticSearch(added, false);
    if (removed.length) void fileOps.setSemanticSearch(removed, true);
    void semantic.apply(semanticSettings).then(() => services.applyMcp(mcpSettings)).then(services.refreshSoon).catch(app.report);
    if (theme !== app.theme.name) chooseTheme(theme).then((state) => (app.theme = state), app.report);
  }

  /** The language applies after a restart: ask, settle unsaved notes like on closing the window, then restart. */
  async function offerRestart() {
    if ((await dialogs.ask({ message: t.restartForLanguage, confirmLabel: t.restartNow })) === null) return;
    if (await queue.run(() => saving.leave(app.tabs))) await invoke('app_restart');
  }

  async function start() {
    const [author, autosave, theme, stored, , , nav, sort, remembered] = await Promise.all([
      invoke<string | null>('settings_author'),
      invoke<Autosave>('settings_autosave'),
      startTheme(),
      invoke<string>('settings_language'),
      semantic.load(),
      services.load(),
      invoke<NavigationState>('settings_navigation'),
      invoke<TagSort>('settings_tag_sort'),
      invoke<string | null>('settings_doc_root'),
    ]);
    app.defaultAuthor = author ?? '';
    app.autosave = autosave;
    app.theme = theme;
    app.storedLanguage = isLanguage(stored) ? stored : language;
    navigation = nav;
    tagSort = sort;
    if (remembered) {
      await queue.run(() => docRoot.openDocRoot(remembered));
      if (!app.storage) app.message = `${t.docRootUnavailable(remembered)} (${app.message})`;
    }
    ready = true;
    // The web version is updated by whoever deploys it.
    if (!WEB) {
      app.checkUpdates = await invoke<boolean>('settings_check_updates');
      if (app.checkUpdates) app.update = await newerRelease(appVersion);
    }
  }

  onMount(() => {
    void start().catch((e) => (app.message = errorText(e)));
    // Leaving unsaved text behind is not allowed; a conflict has to be resolved first.
    const closing = getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await queue.run(() => saving.leave(app.tabs)))) event.preventDefault();
    });
    return () => { void closing.then((off) => off()); docRoot.close(); };
  });
</script>

<svelte:window onkeydown={onKey} />

{#snippet action(label: string, Icon: typeof FilePlus, run: () => void, disabled: boolean)}
  <button type="button" class="nw-btn-icon" onclick={run} {disabled} aria-label={label} title={label}><Icon size={15} /></button>
{/snippet}

{#snippet fileActions()}
  <div class="actions" role="toolbar" aria-label={t.fileActions}>
    {@render action(t.newNote, FilePlus, () => void fileOps.newNote(), !app.docRoot)}
    {@render action(t.newFolder, FolderPlus, () => void fileOps.newFolder(), !app.docRoot)}
    {@render action(t.rename, Pencil, () => void fileOps.rename(), !app.selected || !!app.selected.readOnly)}
    {@render action(t.delete, Trash, () => void fileOps.remove(), !app.selected || !!app.selected.readOnly)}
    <span class="gap"></span>
    <!-- The tree is hidden while search results are shown. -->
    {@render action(t.expandAll, ChevronsUpDown, app.expandAll, app.results !== null || !app.entries.some((e) => e.kind === 'dir'))}
    {@render action(t.collapseAll, ChevronsDownUp, () => app.expanded.clear(), app.results !== null || !app.expanded.size)}
  </div>
{/snippet}

<div class="root">
{#if WEB}{#await import('./web/WebHeader.svelte') then { default: WebHeader }}<WebHeader />{/await}{/if}
<div class="app">
  <Navigation bind:this={navigationPanel} state={navigation} change={changeNavigation} menu={menus.openAppMenu}
    menuDisabled={!ready} menuTitle={app.docRoot ?? ''} {docRootName} hasDocRoot={!!app.docRoot}
    onFocusSearch={() => void focusSearch()} onQuickOpen={openQuickOpen}
    onOpenTrash={() => (dialogs.trashOpen = true)} onOpenSettings={() => (dialogs.settingsOpen = true)}
    dragOutside={() => treePanel?.dragOutside()}>
    {#if app.docRoot}
      <SearchPanel bind:query={app.query} bind:selected={app.tagFilter} bind:tagMode={app.tagMode} bind:byMeaning={app.semanticMode} semanticAvailable={app.semantic.enabled} tags={app.allTags} indexing={app.indexing} results={app.results} openPath={app.openPath} open={editors.showNote} actions={fileActions} chooseTags={() => (dialogs.tagDialogOpen = true)} />
    {:else}
      {@render fileActions()}
    {/if}
    <TreePanel bind:this={treePanel} {app} {fileOps} menu={menus.openMenu} open={(path, newTab) => void queue.run(() => tabs.openNote(path, newTab))} />
  </Navigation>

  <main>
    {#if app.tabViews.length || app.docRoot}
      <TabBar tabs={app.tabViews} active={app.activeId} side={app.sideId} current={app.currentId}
        hasDocRoot={!!app.docRoot} {inspectorOpen} locked={app.locked} hasBrokenLinks={app.brokenLinks.length > 0}
        menu={menus.openTabMenu}
        activate={(id) => { const tab = app.tabs.find((t) => t.id === id); if (tab) void tabs.activate(tab, true); }}
        close={(id) => void tabs.closeTab(id)} reorder={tabs.reorderTab}
        onNewNote={() => void fileOps.newNote()} onToggleSplit={toggleSplit} onToggleLock={app.toggleLock}
        onToggleInspector={() => (inspectorOpen = !inspectorOpen)} />
    {/if}

    {#if app.openPath}
      <div class="doc-header">
        <div class="doc-identity">
          {#if openDir}<span class="breadcrumb">{openDir} /</span>{/if}
          <strong class="doc-title">{openTitle}</strong>
          {#if !app.readOnly}
            <button type="button" class="nw-btn-icon rename-btn" aria-label={t.rename} title={t.rename}
              onclick={() => void fileOps.rename(noteNode(app.openPath!))}>
              <Pencil size={13} />
            </button>
          {/if}
          {#if app.readOnly}<span class="ro-badge">{t.readOnly}</span>{/if}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="status path" title={t.pathHint} ondblclick={() => void fileOps.rename(noteNode(app.openPath!))}
            oncontextmenu={(e) => { e.preventDefault(); menus.openPathMenu(app.openPath!, e.clientX, e.clientY); }}>
            {app.openPath} — {app.readOnly ? t.readOnly : app.dirty ? t.unsaved : t.saved}
          </span>
        </div>
        <div class="doc-actions">
          {#if !inspectorOpen && app.tags.length}
            <button type="button" class="tag-preview" onclick={() => (inspectorOpen = true)} title={t.showInspector}>
              {#each app.tags.slice(0, 3) as tag (tag)}<span class="chip">{tag}</span>{/each}
              {#if app.tags.length > 3}<span class="chip">+{app.tags.length - 3}</span>{/if}
            </button>
          {/if}
          <button type="button" class={app.dirty && !app.readOnly ? 'nw-btn nw-btn-primary save-btn' : 'nw-btn save-btn'}
            onclick={saving.save} disabled={!app.openPath || app.readOnly} aria-label={t.save} title={t.save}>
            <Save size={14} />
            <span>{t.save}</span>
          </button>
        </div>
      </div>
    {/if}

    {#if app.openPath && app.blocked}
      <div class="banner" role="status">
        <span>{t.remoteBlocked}</span>
        <button type="button" class="nw-btn" onclick={() => app.currentTab()?.noteEditor.allowRemote()}>{t.loadRemote}</button>
      </div>
    {/if}
    {#if app.conflict}
      <div class="banner conflict" role="alert">
        <span>{app.conflict === 'deleted' ? t.conflictDeleted : t.conflictModified}</span>
        <div class="banner-actions">
          {#if app.conflict === 'modified'}
            <button type="button" class="nw-btn" onclick={saving.compare}>{t.compareChanges}</button>
          {/if}
          <button type="button" class="nw-btn nw-btn-primary" onclick={saving.saveCopy}>{t.saveCopy}</button>
          <button type="button" class="nw-btn" onclick={() => saving.resolve('overwrite')}>{app.conflict === 'deleted' ? t.restore : t.overwrite}</button>
          <button type="button" class="nw-btn" onclick={() => saving.resolve('discard')}>{t.discard}</button>
        </div>
      </div>
    {/if}
    {#if app.update}
      <div class="banner update" role="status">
        <span>{t.updateAvailable(app.update.version, appVersion)}</span>
        <span class="banner-actions">
          <button type="button" class="nw-btn nw-btn-primary" onclick={() => void openUrl(app.update!.url).catch(app.report)}>{t.updateOpen}</button>
          <button type="button" class="nw-btn" onclick={() => (app.update = null)}>{t.close}</button>
        </span>
      </div>
    {/if}
    {#if app.message}
      <div class="banner" role="status">
        <span>{app.message}</span>
        <button type="button" class="nw-btn" onclick={() => (app.message = null)}>{t.close}</button>
      </div>
    {/if}

    <EditorArea {app} mount={editors.mountEditor}
      onNewNote={() => void fileOps.newNote()} onQuickOpen={openQuickOpen}
      onFocusSearch={() => void focusSearch()} onChooseDocRoot={() => void docRoot.chooseDocRoot()}
      onCloseSide={tabs.closeSide} onOpenRightById={openRightById} />
  </main>

  {#if app.openPath && inspectorOpen}
    <InspectorPanel title={openTitle} onClose={() => (inspectorOpen = false)}>
      {#if app.canTag || app.readOnly}
        {#each [{ id: app.currentId!, path: app.openPath }] as shown (`${shown.id}:${shown.path}`)}
          <PropertiesPanel bind:open={propertiesOpen} readOnly={app.readOnly} properties={app.properties} tags={app.tags} statuses={app.statuses}
            changeTags={(next) => saving.changeTags(shown.id, next)} change={(name, value) => saving.changeProperty(shown.id, name, value)} authorEntered={saving.authorEntered} />
        {/each}
      {/if}
      <LinksPanel backlinks={app.backlinks} broken={app.brokenLinks} orphans={app.orphans} open={editors.showNote} />
    </InspectorPanel>
  {/if}
</div>
</div>

{#if dialogs.question}
  <Dialog {...dialogs.question} />
{/if}
{#if dialogs.tagDialogOpen}
  {#await import('./ui/TagDialog.svelte') then { default: TagDialog }}
    <TagDialog tags={app.allTags} selected={app.tagFilter} mode={app.tagMode} sort={tagSort} changeSort={changeTagSort}
      apply={(next, nextMode) => { app.tagFilter = next; app.tagMode = nextMode; dialogs.tagDialogOpen = false; }} cancel={() => (dialogs.tagDialogOpen = false)} />
  {/await}
{/if}
{#if dialogs.trashOpen}
  {#await import('./ui/TrashDialog.svelte') then { default: TrashDialog }}
    <TrashDialog trash={trashActions(app, queue, docRoot)} close={() => (dialogs.trashOpen = false)} />
  {/await}
{/if}
{#if dialogs.aboutOpen}
  {#await import('./ui/AboutDialog.svelte') then { default: AboutDialog }}
    <AboutDialog close={() => (dialogs.aboutOpen = false)} report={app.report} />
  {/await}
{/if}
{#if dialogs.settingsOpen}
  {#await import('./ui/SettingsDialog.svelte') then { default: SettingsDialog }}
    <SettingsDialog autosave={app.autosave} checkUpdates={app.checkUpdates} theme={app.theme} semantic={app.semantic} semanticStatus={app.semanticStatus} mcp={app.mcp} usageLogDefault={app.usageLogDefault} services={app.services} storedLanguage={app.storedLanguage} save={applySettings} cancel={() => (dialogs.settingsOpen = false)}
      reloadThemes={() => void reloadTheme(app.theme.name).then((state) => (app.theme = state))} openThemesFolder={() => void openThemesFolder().catch(app.report)}
      paths={app.paths} openFolder={(kind) => void openAppFolder(kind).catch(app.report)}
      chooseProgram={() => invoke<string | null>('semantic_choose_program', { title: t.semanticExecutable }).catch((e: unknown) => { app.report(e); return null; })}
      mcpToken={() => invoke<string>('mcp_token')}
      semanticInstall={app.semanticInstall} installSemantic={() => void semantic.install().catch(app.report)}
      semanticExclude={app.docRoot ? app.semanticExclude : null} pickFolder={() => dialogs.pickFolder(app.entries.filter((e) => e.kind === 'dir' && !e.path.split('/').some((s) => isHiddenName(s, 'dir'))).map((e) => e.path), t.semanticExcludeAdd)}
      rebuildIndex={app.docRoot ? () => { dialogs.settingsOpen = false; void docRoot.rebuildIndex(); } : null} />
  {/await}
{/if}
{#if dialogs.unsaved}
  {#await import('./ui/UnsavedDialog.svelte') then { default: UnsavedDialog }}
    <UnsavedDialog {...dialogs.unsaved} />
  {/await}
{/if}
{#if dialogs.conflictDiff}
  {#await import('./ui/ConflictDiffDialog.svelte') then { default: ConflictDiffDialog }}
    <ConflictDiffDialog versions={dialogs.conflictDiff} {docRootUrl}
      onSaveCopy={() => void saving.saveCopy()}
      onOverwrite={() => saving.resolve('overwrite')}
      onDiscard={() => saving.resolve('discard')}
      onClose={() => (dialogs.conflictDiff = null)} />
  {/await}
{/if}
{#if dialogs.menu}
  <ContextMenu {...dialogs.menu} close={() => (dialogs.menu = null)} />
{/if}
{#if dialogs.folderChoice}
  {#await import('./ui/PickerDialog.svelte') then { default: PickerDialog }}
    <PickerDialog items={dialogs.folderChoice.folders} filter={filterFolders} key={(f) => f} label={folderLabel}
      title={dialogs.folderChoice.title} placeholder={t.searchFolder} done={(item) => dialogs.folderChoice?.done(item)} />
  {/await}
{/if}
{#if dialogs.linkChoice}
  {#await import('./ui/PickerDialog.svelte') then { default: PickerDialog }}
    <PickerDialog items={dialogs.linkChoice.notes} filter={searchNotes} key={(n) => n.path} label={(n) => n.title} detail={(n) => n.path}
      title={t.searchNotes} placeholder={t.searchNotes} done={(item) => dialogs.linkChoice?.done(item)} />
  {/await}
{/if}
{#if dialogs.quickOpen}
  {#await import('./ui/PickerDialog.svelte') then { default: PickerDialog }}
    <PickerDialog items={app.noteIndex.notes} filter={searchNotes} key={(n) => n.path} label={(n) => n.title} detail={(n) => n.path}
      title={t.quickOpenShort} placeholder={t.searchNotes}
      done={(note, newTab) => { dialogs.quickOpen = false; if (note) editors.showNote(note.path, newTab); }} />
  {/await}
{/if}

<style>
  .root { display: flex; flex-direction: column; height: 100%; }
  .app { display: flex; flex: 1; min-height: 0; }
  main { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }

  .actions { display: flex; align-items: center; gap: 2px; padding: 4px 8px; border-bottom: 1px solid var(--nw-border-light); }
  .actions .gap { flex: 1; }

  .doc-header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
    padding: 6px 12px; border-bottom: 1px solid var(--nw-border-light);
    background: var(--nw-background);
  }
  .doc-identity { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
  .breadcrumb { font-size: 12.5px; color: var(--nw-text-subtle); }
  .doc-title { font-size: 15px; font-weight: 600; color: var(--nw-text); }
  .rename-btn { width: 24px; height: 24px; }
  .ro-badge {
    padding: 1px 6px; border-radius: 99px; font-size: 11px; font-weight: 500;
    background: var(--nw-muted-background); color: var(--nw-text-muted);
  }
  .status { color: var(--nw-text-subtle); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* A double click must open the dialog, not select a word. */
  .path { user-select: none; cursor: default; }

  .doc-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
  .tag-preview {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px;
    border: 0; border-radius: var(--nw-radius-md); background: transparent; cursor: pointer;
  }
  .tag-preview:hover { background: var(--nw-hover); }
  .chip { padding: 1px 7px; border-radius: 99px; background: var(--nw-header-background); font-size: 11.5px; }
  .save-btn { padding: 4px 10px; font-size: 12.5px; }

  .banner {
    display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between;
    padding: 6px 12px; border-bottom: 1px solid var(--nw-border);
    background: var(--nw-warning-background); font-size: 13px;
  }
  .banner-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .banner.update { background: var(--nw-muted-background); }
</style>
