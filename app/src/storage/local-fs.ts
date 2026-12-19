// Storage implementation over a local DocRoot folder, backed by the doc_root_* Tauri commands.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { normalizeDocRootPath, type Storage, type StorageChange, type StorageEntry } from '@notwik/core';

export class LocalFsStorage implements Storage {
  private constructor(readonly root: string) {}

  /** Opens (or with create=true creates) a DocRoot folder; returns its canonical root. */
  static async open(root: string, create = false): Promise<LocalFsStorage> {
    return new LocalFsStorage(await invoke<string>('doc_root_open', { root, create }));
  }

  list(): Promise<StorageEntry[]> {
    return invoke<StorageEntry[]>('doc_root_list');
  }

  readText(path: string): Promise<string> {
    return invoke<string>('doc_root_read', { path: normalizeDocRootPath(path) });
  }

  writeText(path: string, content: string, expected?: string): Promise<void> {
    return invoke('doc_root_write', { path: normalizeDocRootPath(path), content, expected });
  }

  writeBinary(path: string, data: Uint8Array): Promise<void> {
    return invoke('doc_root_write_binary', data, { headers: { 'x-path': encodeURIComponent(normalizeDocRootPath(path)) } });
  }

  copy(from: string, to: string): Promise<void> {
    return invoke('doc_root_copy', { from: normalizeDocRootPath(from), to: normalizeDocRootPath(to) });
  }

  mkdir(path: string): Promise<void> {
    return invoke('doc_root_mkdir', { path: normalizeDocRootPath(path) });
  }

  rename(from: string, to: string): Promise<void> {
    return invoke('doc_root_rename', { from: normalizeDocRootPath(from), to: normalizeDocRootPath(to) });
  }

  remove(path: string): Promise<void> {
    return invoke('doc_root_remove', { path: normalizeDocRootPath(path) });
  }

  async watch(onChange: (change: StorageChange) => void): Promise<() => void> {
    const unlisten = await listen<StorageChange>('doc-root-change', (ev) => onChange(ev.payload));
    await invoke('doc_root_watch');
    return () => {
      unlisten();
      void invoke('doc_root_unwatch');
    };
  }
}
