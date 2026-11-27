// Storage implementation over a local vault folder, backed by the vault_* Tauri commands.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { normalizeVaultPath, type Storage, type StorageChange, type StorageEntry } from '@notwik/core';

export class LocalFsStorage implements Storage {
  private constructor(readonly root: string) {}

  /** Opens (or with create=true creates) a vault folder; returns its canonical root. */
  static async open(root: string, create = false): Promise<LocalFsStorage> {
    return new LocalFsStorage(await invoke<string>('vault_open', { root, create }));
  }

  list(): Promise<StorageEntry[]> {
    return invoke<StorageEntry[]>('vault_list');
  }

  readText(path: string): Promise<string> {
    return invoke<string>('vault_read', { path: normalizeVaultPath(path) });
  }

  writeText(path: string, content: string): Promise<void> {
    return invoke('vault_write', { path: normalizeVaultPath(path), content });
  }

  writeBinary(path: string, data: Uint8Array): Promise<void> {
    return invoke('vault_write_binary', data, { headers: { 'x-path': encodeURIComponent(normalizeVaultPath(path)) } });
  }

  mkdir(path: string): Promise<void> {
    return invoke('vault_mkdir', { path: normalizeVaultPath(path) });
  }

  rename(from: string, to: string): Promise<void> {
    return invoke('vault_rename', { from: normalizeVaultPath(from), to: normalizeVaultPath(to) });
  }

  remove(path: string): Promise<void> {
    return invoke('vault_remove', { path: normalizeVaultPath(path) });
  }

  async watch(onChange: (change: StorageChange) => void): Promise<() => void> {
    const unlisten = await listen<StorageChange>('vault-change', (ev) => onChange(ev.payload));
    await invoke('vault_watch');
    return () => {
      unlisten();
      void invoke('vault_unwatch');
    };
  }
}
