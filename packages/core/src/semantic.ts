// Optional semantic search (D44, spec T88): the interface core talks to, a null implementation and the HTTP client for the notwik-semantic sidecar.
import type { Chunk } from './chunks';
import type { TagMode } from './search';

export interface SemanticNote {
  path: string;
  /** Changes whenever the note file changes; `modified:size`, like the index stamp. */
  stamp: string;
  title: string;
  tags: string[];
  chunks: Chunk[];
}

export interface SemanticHit {
  path: string;
  title: string;
  tags: string[];
  heading: string;
  snippet: string;
  /** 0..1, 1 = best. */
  score: number;
}

export type SemanticMode = 'hybrid' | 'dense' | 'keyword';

export interface SemanticSearchOptions {
  k?: number;
  mode?: SemanticMode;
  tags?: string[];
  tag_mode?: TagMode;
  folder?: string;
}

export class SemanticUnavailableError extends Error {}

export interface SemanticIndex {
  /** True when the service is reachable and its model is loaded. */
  available(): Promise<boolean>;
  /** Tells the service every note stamp; it removes unknown notes and returns the paths that must be uploaded. */
  sync(stamps: { path: string; stamp: string }[]): Promise<{ stale: string[]; removed: number }>;
  upsert(notes: SemanticNote[]): Promise<void>;
  remove(paths: string[]): Promise<void>;
  search(query: string, options?: SemanticSearchOptions): Promise<SemanticHit[]>;
}

/** Used when semantic search is off: nothing is sent, search fails with a clear error so callers can fall back to fulltext. */
export class NullSemanticIndex implements SemanticIndex {
  async available(): Promise<boolean> { return false; }
  async sync(): Promise<{ stale: string[]; removed: number }> { return { stale: [], removed: 0 }; }
  async upsert(): Promise<void> {}
  async remove(): Promise<void> {}
  async search(): Promise<SemanticHit[]> { throw new SemanticUnavailableError('semantic search is not enabled'); }
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** A hanging service must not hold up a search or the sync for good; embedding a batch of notes may take minutes. */
const TIMEOUTS_MS: Record<string, number> = { '/health': 5000, '/v1/search': 30_000 };

/** Client of the sidecar protocol. `fetch` is injectable for tests and for the Tauri HTTP plugin. */
export class HttpSemanticIndex implements SemanticIndex {
  constructor(private baseUrl: string, private token: string, private fetchImpl: Fetch = (url, init) => fetch(url, init)) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl.replace(/\/+$/, '')}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUTS_MS[path] ?? 300_000),
      });
    } catch (e) {
      throw new SemanticUnavailableError(`the semantic service is not reachable (${e instanceof Error ? e.message : String(e)})`);
    }
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      const reason = response.status === 401 ? 'wrong token' : response.status === 503 ? 'the model is still loading' : (data.error ?? `HTTP ${response.status}`);
      throw new SemanticUnavailableError(`semantic service: ${reason}`);
    }
    return data as T;
  }

  async available(): Promise<boolean> {
    try {
      return (await this.call<{ ready?: boolean }>('GET', '/health')).ready === true;
    } catch {
      return false;
    }
  }

  sync(stamps: { path: string; stamp: string }[]) {
    return this.call<{ stale: string[]; removed: number }>('POST', '/v1/sync', { notes: stamps });
  }

  async upsert(notes: SemanticNote[]): Promise<void> {
    await this.call('POST', '/v1/upsert', { notes });
  }

  async remove(paths: string[]): Promise<void> {
    await this.call('POST', '/v1/remove', { paths });
  }

  async search(query: string, options: SemanticSearchOptions = {}): Promise<SemanticHit[]> {
    return (await this.call<{ hits: SemanticHit[] }>('POST', '/v1/search', { query, ...options })).hits;
  }
}
