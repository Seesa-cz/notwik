// Types shared by the UI components and the window modules; plain TS so that tsc can check the modules too.
import type { Conflict } from '@notwik/core';

/** Width and collapsed state of the navigation panel. */
export interface NavigationState { width: number; collapsed: boolean }

export interface MenuItem { label: string; run: () => void; disabled?: boolean }

export type UnsavedChoice = 'save' | 'discard' | 'cancel';
export interface UnsavedQuestion { files: string[]; saveLabel: string; canDiscard: boolean; done: (choice: UnsavedChoice) => void }

export interface Autosave { enabled: boolean; seconds: number }
/** Optional semantic search service (notwik-semantic): address and the token from its data folder. */
export interface SemanticSettings { enabled: boolean; url: string; token: string }
export type SemanticStatus = 'off' | 'connecting' | 'indexing' | 'ready' | 'unreachable';

export type TagSort = 'name' | 'count';

export interface TabView { id: number; path: string; title: string; dirty: boolean; conflict: Conflict }
