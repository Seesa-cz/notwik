// Types shared by the UI components and the window modules; plain TS so that tsc can check the modules too.
import type { Conflict } from '@notwik/core';

/** Width and collapsed state of the navigation panel. */
export interface NavigationState { width: number; collapsed: boolean }

/** `checked` set = a checkbox item; `title` = tooltip. */
export interface MenuItem { label: string; run: () => void; disabled?: boolean; checked?: boolean; title?: string }

export type UnsavedChoice = 'save' | 'discard' | 'cancel';
export interface UnsavedQuestion { files: string[]; saveLabel: string; canDiscard: boolean; done: (choice: UnsavedChoice) => void }

export interface Autosave { enabled: boolean; seconds: number }
/** Optional semantic search service (notwik-semantic): address and the token from its data folder. */
/** The app starts and stops the service itself (D51); the address and the token come from the app. */
export interface SemanticSettings { enabled: boolean; executable: string }
/** The install script run from the settings (T130); `detail` = progress line, program path or failure reason. */
export interface SemanticInstallStatus { state: 'idle' | 'running' | 'done' | 'failed'; detail: string }
export interface McpSettings { enabled: boolean; port: number; writeDir: string; usageLog: boolean; usageLogPath: string; requireToken: boolean }
/** A background service the app runs; `detail` says why a service failed. */
export interface ServiceState { state: 'off' | 'running' | 'failed'; detail: string }
export interface ServicesStatus { semantic: ServiceState; mcp: ServiceState }
/** Which rule chose the app folders (D63): --config, NOTWIK_CONFIG_DIR, notwik-data next to the executable, OS folders. */
export type PathSource = 'argument' | 'environment' | 'portable' | 'system';
/** The folders of the app (D62): settings and themes, logs and token, index cache. */
export interface AppPaths { source: PathSource; config: string; data: string; cache: string }
export type AppFolder = 'config' | 'data' | 'cache';
export type SemanticStatus = 'off' | 'connecting' | 'indexing' | 'ready' | 'unreachable';

export type TagSort = 'name' | 'count';

export interface TabView { id: number; path: string; title: string; dirty: boolean; conflict: Conflict }
