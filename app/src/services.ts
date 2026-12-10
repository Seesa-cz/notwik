// The optional background services the app runs (D51): the MCP server's settings and the state of both services.
import { invoke } from '@tauri-apps/api/core';
import type { AppState } from './app-state.svelte';
import type { AppFolder, AppPaths, McpSettings, ServicesStatus } from './ui/types';

/** A started process can fail a moment later (a taken port), so the state is read again after a change. */
const REFRESH_AFTER_MS = [800, 3000];

/** Opens one of the app folders in the file manager (settings dialog, D62). */
export const openAppFolder = (kind: AppFolder) => invoke<void>('paths_open', { kind });

export class ServiceControl {
  constructor(private readonly app: AppState) {}

  /** Reads the saved MCP settings and the state of the services at startup. */
  load = async () => {
    this.app.mcp = await invoke<McpSettings>('settings_mcp');
    this.app.usageLogDefault = await invoke<string>('mcp_usage_log_default');
    this.app.paths = await invoke<AppPaths>('paths_info');
    await this.refresh();
  };

  refresh = async () => {
    this.app.services = await invoke<ServicesStatus>('services_status');
  };

  /** Saves the MCP settings; the app starts, restarts or stops the server accordingly. */
  applyMcp = async (next: McpSettings) => {
    await invoke('settings_set_mcp', { ...next });
    this.app.mcp = next;
    await this.refresh();
  };

  /** After a change of the settings: look again shortly, when a failed start shows. */
  refreshSoon = () => {
    for (const ms of REFRESH_AFTER_MS) setTimeout(() => void this.refresh().catch(this.app.report), ms);
  };
}
