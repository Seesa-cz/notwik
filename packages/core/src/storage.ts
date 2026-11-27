// Storage abstraction over a vault: local file system now, OneDrive-backed cache later (D13).

export interface StorageEntry {
  /** Vault-relative path with '/' separators. */
  path: string;
  kind: 'file' | 'dir';
  size: number;
  /** Last modification, milliseconds since epoch. */
  modified: number;
}

export interface StorageChange {
  kind: 'created' | 'modified' | 'removed' | 'renamed' | 'other';
  /** Affected vault-relative paths (for 'renamed': [from, to] when known). */
  paths: string[];
}

export interface Storage {
  /** All entries below the vault root, recursively. */
  list(): Promise<StorageEntry[]>;
  readText(path: string): Promise<string>;
  /** Writes atomically (temporary file + rename); creates missing parent folders. */
  writeText(path: string, content: string): Promise<void>;
  /** Creates a new binary file (missing parent folders too); fails when it exists. */
  writeBinary(path: string, data: Uint8Array): Promise<void>;
  mkdir(path: string): Promise<void>;
  /** Fails when the target exists. */
  rename(from: string, to: string): Promise<void>;
  /** Removes a file or a folder with its content. */
  remove(path: string): Promise<void>;
  /** Subscribes to changes made outside the app; returns an unsubscribe function. */
  watch(onChange: (change: StorageChange) => void): Promise<() => void>;
}
