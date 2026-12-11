// Optional semantic search (D44): keeps the notwik-semantic service in step with the DocRoot and answers "by meaning" searches.
import { invoke } from '@tauri-apps/api/core';
import { HttpSemanticIndex, NullSemanticIndex, remapPath, SemanticSync, type SearchHit, type SemanticIndex } from '@notwik/core';
import type { AppState } from './app-state.svelte';
import type { SemanticInstallStatus, SemanticSettings } from './ui/types';

const SYNC_DELAY_MS = 2000;
/** The service needs a moment after the app starts it (model loading); until it answers, the app asks again. */
const RETRY_MS = 4000;
const INSTALL_POLL_MS = 1000;

export class Semantic {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private again = false;

  constructor(private readonly app: AppState) {}

  /** Address and token of the service the app started; fetched once per start of the service. */
  private connection: { url: string; token: string } | null = null;

  private async index(): Promise<SemanticIndex> {
    if (!this.app.semantic.enabled) return new NullSemanticIndex();
    this.connection ??= await invoke<{ url: string; token: string } | null>('semantic_connection');
    return this.connection ? new HttpSemanticIndex(this.connection.url, this.connection.token) : new NullSemanticIndex();
  }

  /** Reads the saved settings at startup. */
  load = async () => {
    this.app.semantic = await invoke<SemanticSettings>('settings_semantic');
    this.syncSoon();
  };

  /** Saves new settings and starts a sync when the service is on. */
  apply = async (next: SemanticSettings) => {
    await invoke('settings_set_semantic', { enabled: next.enabled, executable: next.executable });
    this.connection = null;
    this.app.semantic = next;
    this.app.semanticMode &&= next.enabled;
    this.syncSoon();
  };

  /** Saves the excluded folders of the open DocRoot; the next sync drops their notes from the service, or uploads them again. */
  setExclude = async (folders: string[]) => {
    const docRoot = this.app.docRoot;
    if (!docRoot) return;
    this.app.semanticExclude = await invoke<string[]>('settings_set_semantic_exclude', { docRoot, folders });
    this.syncSoon();
  };

  /** Keeps the list in step with a folder renamed or moved in the app (`to` null = deleted). */
  relocated = (from: string, to: string | null) => {
    const list = this.app.semanticExclude;
    const next = to === null
      ? list.filter((f) => remapPath(f, from, '\n') === f)
      : list.map((f) => remapPath(f, from, to));
    if (next.some((f, i) => f !== list[i]) || next.length !== list.length) void this.setExclude(next).catch(this.app.report);
  };

  /** Runs the install script (T130) and follows it; when it is done the app has saved the program path already. */
  install = async () => {
    await invoke('semantic_install');
    for (;;) {
      const status = await invoke<SemanticInstallStatus>('semantic_install_status');
      this.app.semanticInstall = status;
      if (status.state !== 'running') break;
      await new Promise((resolve) => setTimeout(resolve, INSTALL_POLL_MS));
    }
    if (this.app.semanticInstall.state === 'done') {
      this.app.semantic = { ...this.app.semantic, executable: this.app.semanticInstall.detail };
      this.connection = null;
      this.syncSoon();
    }
  };

  /** After the index changed: uploads changed notes once things have been quiet for a moment. */
  syncSoon = () => {
    clearTimeout(this.timer);
    if (!this.app.semantic.enabled) {
      this.app.semanticStatus = 'off';
      return;
    }
    this.timer = setTimeout(() => void this.run(), SYNC_DELAY_MS);
  };

  private async run(): Promise<void> {
    const app = this.app;
    if (this.running) { this.again = true; return; }
    this.running = true;
    try {
      app.semanticStatus = 'connecting';
      const index = await this.index();
      if (!app.storage || !(await index.available())) {
        app.semanticStatus = 'unreachable';
        // The service may still be starting.
        if (app.semantic.enabled) this.timer = setTimeout(() => void this.run(), RETRY_MS);
        return;
      }
      app.semanticStatus = 'indexing';
      await new SemanticSync(app.storage, index, app.semanticExclude).syncAll(app.entries);
      app.semanticStatus = 'ready';
    } catch {
      app.semanticStatus = 'unreachable';
    } finally {
      this.running = false;
      if (this.again) { this.again = false; this.syncSoon(); }
    }
  }

  /** Notes closest in meaning to the query; an unreachable service gives no hits and sets the status. */
  search = async (query: string): Promise<SearchHit[]> => {
    try {
      const hits = await (await this.index()).search(query, { k: 20, tags: this.app.tagFilter.length ? this.app.tagFilter : undefined });
      return hits.map((h) => ({ path: h.path, title: h.title, tags: h.tags, snippet: h.heading ? `${h.heading}: ${h.snippet}` : h.snippet }));
    } catch {
      this.app.semanticStatus = 'unreachable';
      return [];
    }
  };
}
