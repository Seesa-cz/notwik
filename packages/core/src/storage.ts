// Storage abstraction over a DocRoot, implemented by the app on the local file system (D13).

export interface StorageEntry {
  /** DocRoot-relative path with '/' separators. */
  path: string;
  kind: 'file' | 'dir';
  size: number;
  /** Last modification, milliseconds since epoch. */
  modified: number;
}

export interface StorageChange {
  kind: 'created' | 'modified' | 'removed' | 'renamed' | 'other';
  /** Affected DocRoot-relative paths (for 'renamed': [from, to] when known). */
  paths: string[];
}

export interface Storage {
  /** Location of the DocRoot on disk; counted into the OneDrive path length. Empty or missing = not known. */
  readonly root?: string;
  /** All entries below the DocRoot, recursively. */
  list(): Promise<StorageEntry[]>;
  readText(path: string): Promise<string>;
  /**
   * Writes atomically (temporary file + rename); creates missing parent folders. With `expected` the write fails and changes nothing
   * unless the file still has that content; '' = the file is missing or empty (T196).
   */
  writeText(path: string, content: string, expected?: string): Promise<void>;
  /** Creates a new binary file (missing parent folders too); fails when it exists. */
  writeBinary(path: string, data: Uint8Array): Promise<void>;
  mkdir(path: string): Promise<void>;
  /** Copies a file (missing parent folders too); fails when the target exists. */
  copy(from: string, to: string): Promise<void>;
  /** Fails when the target exists. */
  rename(from: string, to: string): Promise<void>;
  /** Removes a file or a folder with its content. */
  remove(path: string): Promise<void>;
  /** Subscribes to changes made outside the app; returns an unsubscribe function. */
  watch(onChange: (change: StorageChange) => void): Promise<() => void>;
}

/** The file no longer has the content the writer expected. */
export class WriteConflictError extends Error {
  constructor(path: string) {
    super(`${path}: changed meanwhile by somebody else`);
  }
}

/**
 * Changes a file without dropping what others wrote meanwhile: on a newer version `change` runs again on it. Returns whether the file was
 * written; nothing is when `change` gives back the same text. Conflicts are told by the content, as errors of the app's commands are plain text.
 */
export async function updateText(storage: Storage, path: string, change: (content: string) => string): Promise<boolean> {
  let content = await storage.readText(path);
  for (;;) {
    const next = change(content);
    if (next === content) return false;
    try {
      await storage.writeText(path, next, content);
      return true;
    } catch (e) {
      const current = await storage.readText(path);
      if (current === content) throw e;
      content = current;
    }
  }
}
