// The DocRoot trash in the settings (T150): MCP and web deletions in .notwik-trash, listed, restored and purged through the open storage.
import { listTrash, purgeTrash, restoreFromTrash, type TrashItem } from '@notwik/core';
import type { AppState } from './app-state.svelte';
import type { DocRoot } from './doc-root';
import type { Queue } from './queue';

export interface TrashActions {
  list(): Promise<TrashItem[]>;
  /** Puts the items back; returns the paths they got (a taken name gets a free one). */
  restore(items: TrashItem[]): Promise<string[]>;
  purge(ids: string[] | 'all'): Promise<void>;
}

export function trashActions(app: AppState, queue: Queue, docRoot: DocRoot): TrashActions {
  return {
    list: async () => (app.storage ? listTrash(app.storage, await app.storage.list()) : []),
    restore: async (items) => (await queue.run(async () => {
      const storage = app.storage!;
      const paths: string[] = [];
      // One after another with a fresh listing: two restored notes may want the same name.
      for (const item of items) paths.push(await restoreFromTrash(storage, await storage.list(), item));
      await docRoot.refresh();
      return paths;
    })) ?? [],
    purge: async (ids) => {
      await queue.run(() => purgeTrash(app.storage!, ids));
    },
  };
}
