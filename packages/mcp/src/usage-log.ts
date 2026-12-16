// Usage log of the MCP server (D52): one JSON line per tool call, for analysing how agents use the notes.
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname } from 'node:path';
import { isoTimestamp } from '@notwik/core';

const ANSWER_CHARS = 300;
const LONG_ARG = 200;
const TOP_HITS = 5;

export interface UsageContext {
  log?: UsageLog;
  /** Who is calling (HTTP User-Agent); the stdio server asks the connected client instead. */
  client?: string;
}

export interface UsageCall {
  tool: string;
  args: Record<string, unknown>;
  ms: number;
  /** The answer text as sent to the agent. */
  answer: string;
  /** The tool's result value; a search result shows its hits. */
  value?: unknown;
  error?: string;
  client?: string;
}

/** Arguments for the log: a long text (a note body) is replaced by its length. */
export function loggedArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue;
    if (typeof value === 'string' && value.length > LONG_ARG) out[`${key}_chars`] = value.length;
    else out[key] = value;
  }
  return out;
}

export class UsageLog {
  private readonly machine = hostname();
  private dirReady = false;

  constructor(readonly path: string, private readonly maxBytes = 5 * 1024 * 1024, private readonly backups = 5, private now: () => Date = () => new Date()) {}

  /** Appends the record of a call; a log that cannot be written never fails the call. */
  record(call: UsageCall): void {
    const value = call.value as { hits?: { path?: string; score?: number }[] } | undefined;
    const hits = Array.isArray(value?.hits) ? value.hits : undefined;
    const line = {
      ts: isoTimestamp(this.now()),
      machine: this.machine,
      client: call.client ?? '',
      tool: call.tool,
      args: loggedArgs(call.args),
      duration_ms: Math.round(call.ms * 10) / 10,
      ...(call.error !== undefined ? { error: call.error } : {}),
      response_chars: call.answer.length,
      response: call.answer.slice(0, ANSWER_CHARS),
      ...(hits ? { results_n: hits.length, top: hits.slice(0, TOP_HITS).map((h) => ({ path: h.path, score: h.score })) } : {}),
    };
    try {
      if (!this.dirReady) {
        mkdirSync(dirname(this.path), { recursive: true });
        this.dirReady = true;
      }
      this.rotate();
      appendFileSync(this.path, `${JSON.stringify(line)}\n`, 'utf8');
    } catch (e) {
      console.error(`usage log: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private rotate(): void {
    if (!existsSync(this.path) || statSync(this.path).size < this.maxBytes) return;
    rmSync(`${this.path}.${this.backups}`, { force: true });
    for (let i = this.backups - 1; i >= 1; i--) {
      if (existsSync(`${this.path}.${i}`)) renameSync(`${this.path}.${i}`, `${this.path}.${i + 1}`);
    }
    renameSync(this.path, `${this.path}.1`);
  }
}
