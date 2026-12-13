<!-- Main window: navigation (search, tree), tabs with one or two notes side by side, properties, links panel, dialogs.
     Wires the window modules (state in AppState, one queue for all file operations, D16), window keys and startup. -->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import './theme';
  import { startTheme, reloadTheme, chooseTheme, openThemesFolder } from './theme-files';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { convertFileSrc, invoke } from '@tauri-apps/api/core';
  import ChevronsDownUp from '@lucide/svelte/icons/chevrons-down-up';
  import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
  import FilePlus from '@lucide/svelte/icons/file-plus';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Trash from '@lucide/svelte/icons/trash';
  import { isHiddenName, searchNotes } from '@notwik/core';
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
  import LinksPanel from './ui/LinksPanel.svelte';
  import PickerDialog from './ui/PickerDialog.svelte';
  import PropertiesPanel from './ui/PropertiesPanel.svelte';
  import SearchPanel from './ui/SearchPanel.svelte';
  import Navigation from './ui/Navigation.svelte';
  import SettingsDialog from './ui/SettingsDialog.svelte';
  import TagDialog from './ui/TagDialog.svelte';
  import TrashDialog from './ui/TrashDialog.svelte';
  import TabBar from './ui/TabBar.svelte';
  import UnsavedDialog from './ui/UnsavedDialog.svelte';
  import type { Autosave, McpSettings, NavigationState, SemanticSettings, TagSort } from './ui/types';
  import TreePanel from './ui/TreePanel.svelte';
  import { WEB } from './platform';
  import WebHeader from './web/WebHeader.svelte';

  const app = new AppState();
  const dialogs = new Dialogs();
  const queue = new Queue(app.report, () => { tabs.dropClosed(); app.sync(); tabs.storeTabs(); });
  const tabs: Tabs = new Tabs(app, queue, { releaseCurrent: () => saving.releaseCurrent(), leave: (which) => saving.leave(which) }, convertFileSrc('', 'docroot'));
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
    if (!app.semantic.enabled || !app.semanticMode || !query) { app.semanticHits = null; return; }
    const timer = setTimeout(() => void semantic.search(query).then((hits) => (app.semanticHits = hits)), 300);
    return () => clearTimeout(timer);
  });
  const fileOps = new FileOps(app, dialogs, queue, tabs, saving, docRoot);
  const editors = new Editors(app, dialogs, queue, tabs, saving, docRoot, { onKey: (e) => onKey(e), focusSearch: () => focusSearch() });
  const menus = new Menus(app, dialogs, tabs, docRoot, fileOps, editors.showNote);

  let ready = $state(false);
  let propertiesOpen = $state(true);
  let tagSort = $state<TagSort>('name');
  let navigation = $state.raw<NavigationState>({ width: 280, collapsed: false });
  let navigationPanel = $state<Navigation>();
  let treePanel = $state<TreePanel>();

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

  function onKey(e: KeyboardEvent) {
    if (dialogs.anyOpen || !(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (e.shiftKey && key === 'f') void focusSearch();
    else if (key === 's') saving.save();
    else if (key === 'w' && app.currentId !== null) void tabs.closeTab(app.currentId);
    else if (key === 'tab') tabs.cycleTab(e.shiftKey ? -1 : 1);
    else return;
    e.preventDefault();
  }

  function applySettings(next: Autosave, theme: string, semanticSettings: SemanticSettings, mcpSettings: McpSettings, languageChoice: Language, semanticExclude: string[]) {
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
    app.defaultAuthor = (await invoke<string | null>('settings_author')) ?? '';
    app.autosave = await invoke<Autosave>('settings_autosave');
    app.theme = await startTheme();
    const stored = await invoke<string>('settings_language');
    app.storedLanguage = isLanguage(stored) ? stored : language;
    await semantic.load();
    await services.load();
    navigation = await invoke<NavigationState>('settings_navigation');
    tagSort = await invoke<TagSort>('settings_tag_sort');
    const remembered = await invoke<string | null>('settings_doc_root');
    if (remembered) {
      await queue.run(() => docRoot.openDocRoot(remembered));
      if (!app.storage) app.message = `${t.docRootUnavailable(remembered)} (${app.message})`;
    }
    ready = true;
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
  <button type="button" onclick={run} {disabled} aria-label={label} title={label}><Icon size={16} /></button>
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
{#if WEB}<WebHeader />{/if}
<div class="app">
  <Navigation bind:this={navigationPanel} state={navigation} change={changeNavigation} menu={menus.openAppMenu}
    menuDisabled={!ready} menuTitle={app.docRoot ?? ''} dragOutside={() => treePanel?.dragOutside()}>
    {#if app.docRoot}
      <SearchPanel bind:query={app.query} bind:selected={app.tagFilter} bind:byMeaning={app.semanticMode} semanticAvailable={app.semantic.enabled} tags={app.allTags} indexing={app.indexing} results={app.results} openPath={app.openPath} open={editors.showNote} actions={fileActions} chooseTags={() => (dialogs.tagDialogOpen = true)} />
    {:else}
      {@render fileActions()}
    {/if}
    <TreePanel bind:this={treePanel} {app} {fileOps} menu={menus.openMenu} open={(path, newTab) => void queue.run(() => tabs.openNote(path, newTab))} />
  </Navigation>
  <main>
    {#if app.tabViews.length}
      <TabBar tabs={app.tabViews} active={app.activeId} side={app.sideId} current={app.currentId} menu={menus.openTabMenu} activate={(id) => { const tab = app.tabs.find((t) => t.id === id); if (tab) void tabs.activate(tab, true); }} close={(id) => void tabs.closeTab(id)} reorder={tabs.reorderTab} />
    {/if}
    <div class="bar">
      <button type="button" onclick={saving.save} disabled={!app.openPath || app.readOnly}>{t.save}</button>
      <span class="status">
        {#if app.openPath}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="path" title={t.pathHint} ondblclick={() => void fileOps.rename(noteNode(app.openPath!))}
            oncontextmenu={(e) => { e.preventDefault(); menus.openPathMenu(app.openPath!, e.clientX, e.clientY); }}>{app.openPath}</span>
          — {app.readOnly ? t.readOnly : app.dirty ? t.unsaved : t.saved}
        {/if}
      </span>
      {#if app.sideId !== null}
        <button type="button" class="push" aria-pressed={app.locked} class:on={app.locked} onclick={app.toggleLock}>{app.locked ? '🔒' : '🔓'} {t.lockScroll}</button>
        <button type="button" onclick={tabs.closeSide}>{t.closeSide}</button>
      {/if}
    </div>
    {#if app.openPath && (app.canTag || app.readOnly)}
      {#each [{ id: app.currentId!, path: app.openPath }] as shown (`${shown.id}:${shown.path}`)}
        <PropertiesPanel bind:open={propertiesOpen} readOnly={app.readOnly} properties={app.properties} tags={app.tags} statuses={app.statuses}
          changeTags={(next) => saving.changeTags(shown.id, next)} change={(name, value) => saving.changeProperty(shown.id, name, value)} authorEntered={saving.authorEntered} />
      {/each}
    {/if}
    {#if app.openPath && app.blocked}
      <div class="banner" role="status">
        <span>{t.remoteBlocked}</span>
        <button type="button" onclick={() => app.currentTab()?.noteEditor.allowRemote()}>{t.loadRemote}</button>
      </div>
    {/if}
    {#if app.conflict}
      <div class="banner" role="alert">
        <span>{app.conflict === 'deleted' ? t.conflictDeleted : t.conflictModified}</span>
        <button type="button" onclick={saving.saveCopy}>{t.saveCopy}</button>
        <button type="button" onclick={() => saving.resolve('overwrite')}>{app.conflict === 'deleted' ? t.restore : t.overwrite}</button>
        <button type="button" onclick={() => saving.resolve('discard')}>{t.discard}</button>
      </div>
    {/if}
    {#if app.message}
      <div class="banner" role="status">
        <span>{app.message}</span>
        <button type="button" onclick={() => (app.message = null)}>{t.close}</button>
      </div>
    {/if}
    <EditorArea {app} mount={editors.mountEditor} />
    {#if app.openPath}<LinksPanel backlinks={app.backlinks} broken={app.brokenLinks} orphans={app.orphans} open={editors.showNote} />{/if}
  </main>
</div>
</div>

{#if dialogs.question}
  <Dialog {...dialogs.question} />
{/if}
{#if dialogs.tagDialogOpen}
  <TagDialog tags={app.allTags} selected={app.tagFilter} sort={tagSort} changeSort={changeTagSort}
    apply={(next) => { app.tagFilter = next; dialogs.tagDialogOpen = false; }} cancel={() => (dialogs.tagDialogOpen = false)} />
{/if}
{#if dialogs.trashOpen}
  <TrashDialog trash={trashActions(app, queue, docRoot)} close={() => (dialogs.trashOpen = false)} />
{/if}
{#if dialogs.settingsOpen}
  <SettingsDialog autosave={app.autosave} theme={app.theme} semantic={app.semantic} semanticStatus={app.semanticStatus} mcp={app.mcp} usageLogDefault={app.usageLogDefault} services={app.services} storedLanguage={app.storedLanguage} save={applySettings} cancel={() => (dialogs.settingsOpen = false)}
    reloadThemes={() => void reloadTheme(app.theme.name).then((state) => (app.theme = state))} openThemesFolder={() => void openThemesFolder().catch(app.report)}
    paths={app.paths} openFolder={(kind) => void openAppFolder(kind).catch(app.report)}
    semanticInstall={app.semanticInstall} installSemantic={() => void semantic.install().catch(app.report)}
    semanticExclude={app.docRoot ? app.semanticExclude : null} pickFolder={() => dialogs.pickFolder(app.entries.filter((e) => e.kind === 'dir' && !e.path.split('/').some((s) => isHiddenName(s, 'dir'))).map((e) => e.path), t.semanticExcludeAdd)}
    rebuildIndex={app.docRoot ? () => { dialogs.settingsOpen = false; void docRoot.rebuildIndex(); } : null} />
{/if}
{#if dialogs.unsaved}
  <UnsavedDialog {...dialogs.unsaved} />
{/if}
{#if dialogs.menu}
  <ContextMenu {...dialogs.menu} close={() => (dialogs.menu = null)} />
{/if}
{#if dialogs.folderChoice}
  <PickerDialog items={dialogs.folderChoice.folders} filter={filterFolders} key={(f) => f} label={folderLabel}
    title={dialogs.folderChoice.title} placeholder={t.searchFolder} done={dialogs.folderChoice.done} />
{/if}
{#if dialogs.linkChoice}
  <PickerDialog items={dialogs.linkChoice.notes} filter={searchNotes} key={(n) => n.path} label={(n) => n.title} detail={(n) => n.path}
    title={t.searchNotes} placeholder={t.searchNotes} done={dialogs.linkChoice.done} />
{/if}

<style>
  :global(body), :global(dialog) { background: var(--nw-background); color: var(--nw-text); }
  .root { display: flex; flex-direction: column; height: 100%; }
  .app { display: flex; flex: 1; min-height: 0; }
  main { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 8px; }
  .actions { display: flex; gap: 2px; padding: 0 8px 4px; }
  .actions button { display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; }
  .actions .gap { flex: 1; }
  .status { color: var(--nw-text-muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* A double click must open the dialog, not select a word. */
  .path { user-select: none; cursor: default; }
  .banner { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 6px 8px; background: var(--nw-warning-background); }
  .push { margin-left: auto; }
  button.on { background: var(--nw-hover); }
</style>
