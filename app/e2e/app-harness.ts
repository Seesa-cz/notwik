// Test page: the whole app over an in-memory fake of the Tauri backend (doc_root_*, settings_*, index_*).
// A test can seed it before the page loads with `window.notwikSeed` (see FakeSeed); state is on `window.fake`.
import { emit } from '@tauri-apps/api/event';
import { mockConvertFileSrc, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type { StorageEntry } from '@notwik/core';

export interface FakeSeed {
  /** DocRoot-relative path → file content; folders are implied by the paths. */
  files?: Record<string, string>;
  /** Extra empty folders. */
  dirs?: string[];
  autosave?: { enabled: boolean; seconds: number };
  /** Theme files by name (without .txt) and the chosen theme. */
  themes?: Record<string, string>;
  theme?: string | null;
  semantic?: { enabled: boolean; executable?: string };
  mcp?: { enabled: boolean; port: number; writeDir: string; usageLog?: boolean; usageLogPath?: string; requireToken?: boolean };
  language?: 'cs' | 'en';
  /** Update check at startup (T169); off unless a test turns it on, so no test reaches GitHub by accident. */
  checkUpdates?: boolean;
  /** Remembered DocRoot; null starts without one. */
  docRoot?: string | null;
  /** Remembered tabs of the DocRoot. */
  tabs?: { tabs: string[]; active: string | null; side: string | null };
}

export interface Fake {
  root: string;
  files: Map<string, string>;
  dirs: Set<string>;
  /** Paths moved to the trash, in order. */
  trashed: string[];
  settings: Record<string, unknown> & { semantic: { enabled: boolean; executable: string }; mcp: { enabled: boolean; port: number; writeDir: string; usageLog: boolean; usageLogPath: string; requireToken: boolean } };
  /** Theme files by name, as in the themes folder. */
  themes: Map<string, string>;
  /** Every invoked command, in order. */
  calls: string[];
  /** App folders opened from the settings (paths_open), in order. */
  openedFolders: string[];
  /** URLs handed to the system browser (opener plugin), in order. */
  openedUrls: string[];
  /** Changes a file as another program would and sends the watcher event. */
  /** Why a service the app started is not running (set by a test). */
  serviceProblems: { semantic?: string; mcp?: string };
  /** Polls of semantic_install_status that still report 'running' before the fake install ends (set by a test). */
  installPolls: number;
  /** Delays every write of a note (a slow disk); the write is applied after the delay. */
  writeDelayMs: number;
  externalWrite(path: string, content: string): Promise<void>;
}

declare global {
  interface Window { notwikSeed?: FakeSeed; fake?: Fake }
}

const ROOT = '/fake/DocRoot';
const seed: FakeSeed = window.notwikSeed ?? {};
const files = new Map(Object.entries(seed.files ?? {}));
const dirs = new Set<string>(seed.dirs ?? []);
const themes = new Map(Object.entries(seed.themes ?? {}));
const parents = (path: string) => path.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'));
for (const path of files.keys()) parents(path).forEach((d) => dirs.add(d));
let mtime = Date.now();
const modified = new Map<string, number>([...files.keys()].map((p) => [p, mtime]));

const fake: Fake = {
  root: ROOT,
  files,
  dirs,
  trashed: [],
  calls: [],
  openedFolders: [],
  openedUrls: [],
  writeDelayMs: 0,
  serviceProblems: {},
  installPolls: 0,
  themes,
  settings: {
    author: null,
    autosave: seed.autosave ?? { enabled: false, seconds: 2 },
    navigation: { width: 260, collapsed: false },
    tagSort: 'name',
    theme: seed.theme ?? null,
    language: seed.language ?? 'cs',
    checkUpdates: seed.checkUpdates ?? false,
    semantic: { enabled: false, executable: '', ...seed.semantic },
    mcp: { enabled: false, port: 7732, writeDir: '.', usageLog: true, usageLogPath: '', requireToken: false, ...seed.mcp },
    docRoot: seed.docRoot === undefined ? ROOT : seed.docRoot,
    tabs: seed.tabs ?? { tabs: [], active: null, side: null },
  },
  async externalWrite(path, content) {
    write(path, content);
    await emit('doc-root-change', { kind: 'modified', paths: [path] });
  },
};
window.fake = fake;

function write(path: string, content: string) {
  parents(path).forEach((d) => dirs.add(d));
  files.set(path, content);
  modified.set(path, ++mtime);
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);
const exists = (path: string) => files.has(path) || dirs.has(path);
const fail = (message: string): never => { throw message; };

function list(): StorageEntry[] {
  return [
    ...[...dirs].map((path): StorageEntry => ({ path, kind: 'dir', size: 0, modified: 0 })),
    ...[...files].map(([path, text]): StorageEntry => ({ path, kind: 'file', size: text.length, modified: modified.get(path)! })),
  ];
}

function rename(from: string, to: string) {
  if (!exists(from)) fail(`${from}: not found`);
  if (exists(to)) fail(`${to}: already exists`);
  parents(to).forEach((d) => dirs.add(d));
  const move = (path: string) => to + path.slice(from.length);
  for (const d of [...dirs].filter((d) => under(d, from))) { dirs.delete(d); dirs.add(move(d)); }
  for (const [p, text] of [...files].filter(([p]) => under(p, from))) {
    files.delete(p);
    files.set(move(p), text);
    modified.set(move(p), modified.get(p)!);
  }
}

function remove(path: string) {
  if (!path) fail('cannot remove the DocRoot');
  if (!exists(path)) fail(`${path}: not found`);
  for (const d of [...dirs].filter((d) => under(d, path))) dirs.delete(d);
  for (const p of [...files.keys()].filter((p) => under(p, path))) files.delete(p);
  fake.trashed.push(path);
}

type Args = Record<string, any>;
const commands: Record<string, (a: Args) => unknown> = {
  load_note: () => null,
  settings_author: () => fake.settings.author,
  settings_set_author: (a) => { fake.settings.author = a.author; },
  settings_autosave: () => fake.settings.autosave,
  settings_set_autosave: (a) => { fake.settings.autosave = { enabled: a.enabled, seconds: a.seconds }; },
  settings_navigation: () => fake.settings.navigation,
  settings_set_navigation: (a) => { fake.settings.navigation = { width: a.width, collapsed: a.collapsed }; },
  settings_tag_sort: () => fake.settings.tagSort,
  settings_set_tag_sort: (a) => { fake.settings.tagSort = a.sort; },
  settings_theme: () => fake.settings.theme,
  settings_set_theme: (a) => { fake.settings.theme = a.name; },
  settings_language: () => fake.settings.language,
  settings_check_updates: () => fake.settings.checkUpdates,
  settings_set_check_updates: (a) => { fake.settings.checkUpdates = a.enabled; },
  app_restart: () => {},
  settings_set_language: (a) => { fake.settings.language = a.language; },
  settings_semantic: () => fake.settings.semantic,
  settings_set_semantic: (a) => { fake.settings.semantic = { enabled: a.enabled, executable: a.executable }; },
  // The fake install runs for `installPolls` status reads, then reports the path and saves it like the app does.
  semantic_install: () => {},
  semantic_install_status: () => {
    if (fake.installPolls > 0) { fake.installPolls -= 1; return { state: 'running', detail: 'Installing notwik-semantic' }; }
    fake.settings.semantic.executable = '/fake/bin/notwik-semantic';
    return { state: 'done', detail: '/fake/bin/notwik-semantic' };
  },
  settings_mcp: () => fake.settings.mcp,
  settings_set_mcp: (a) => { fake.settings.mcp = { enabled: a.enabled, port: a.port, writeDir: a.writeDir, usageLog: a.usageLog, usageLogPath: a.usageLogPath, requireToken: a.requireToken }; },
  mcp_token: () => 'mcp-tok',
  mcp_usage_log_default: () => '/fake/data/logs/mcp-usage.jsonl',
  // The app starts the processes; the fake reports them as running when enabled, or as the failure the test sets.
  services_status: () => ({
    semantic: fake.settings.semantic.enabled ? (fake.serviceProblems.semantic ? { state: 'failed', detail: fake.serviceProblems.semantic } : { state: 'running', detail: '' }) : { state: 'off', detail: '' },
    mcp: fake.settings.mcp.enabled ? (fake.serviceProblems.mcp ? { state: 'failed', detail: fake.serviceProblems.mcp } : { state: 'running', detail: '' }) : { state: 'off', detail: '' },
  }),
  semantic_connection: () => (fake.settings.semantic.enabled ? { url: 'http://127.0.0.1:7731', token: 'tok' } : null),
  themes_list: () => [...themes.keys()].sort(),
  theme_read: (a) => themes.get(a.name) ?? fail(`${a.name}: not found`),
  // Like the real command, an existing file is kept.
  theme_install: (a) => { if (!themes.has(a.name)) themes.set(a.name, a.text); },
  themes_dir_open: () => null,
  paths_info: () => ({ source: 'system', config: '/fake/config/notwik-dev', data: '/fake/data/notwik-dev', cache: '/fake/cache/notwik-dev' }),
  paths_open: (a) => { fake.openedFolders.push(a.kind); },
  settings_doc_root: () => fake.settings.docRoot,
  settings_set_doc_root: () => { fake.settings.docRoot = ROOT; },
  settings_tabs: () => fake.settings.tabs,
  settings_set_tabs: (a) => { fake.settings.tabs = { tabs: a.tabs, active: a.active, side: a.side }; },
  index_load: () => null,
  index_save: () => null,
  index_rebuild: () => null,
  doc_root_open: (a) => (a.root === ROOT ? ROOT : fail(`${a.root}: not a folder`)),
  // The real backend hands out a fresh listing every time.
  doc_root_list: () => list(),
  doc_root_read: (a) => files.get(a.path) ?? fail(`${a.path}: not found`),
  doc_root_write: (a) => { if (dirs.has(a.path)) fail(`${a.path}: is a folder`); if (a.expected !== undefined && (files.get(a.path) ?? '') !== a.expected) fail(`${a.path}: changed meanwhile`); write(a.path, a.content); },
  doc_root_copy: (a) => {
    const text = files.get(a.from) ?? fail(`${a.from}: not found`);
    if (exists(a.to)) fail(`${a.to}: already exists`);
    write(a.to, text);
  },
  doc_root_mkdir: (a) => { [...parents(a.path), a.path].forEach((d) => dirs.add(d)); },
  doc_root_rename: (a) => rename(a.from, a.to),
  doc_root_remove: (a) => remove(a.path),
  doc_root_watch: () => null,
  doc_root_unwatch: () => null,
  doc_root_choose: () => ROOT,
  semantic_choose_program: () => '/fake/picked/notwik-semantic',
  'plugin:opener|open_url': (a) => { fake.openedUrls.push(a.url); },
};

mockWindows('main');
mockConvertFileSrc('linux');
mockIPC(async (cmd, args) => {
  fake.calls.push(cmd);
  const run = commands[cmd];
  if (!run) throw `fake backend: unknown command ${cmd}`;
  if (cmd === 'doc_root_write' && fake.writeDelayMs) await new Promise((resolve) => setTimeout(resolve, fake.writeDelayMs));
  // Structured clone, as the real IPC never shares objects with the backend.
  return structuredClone(run((args ?? {}) as Args));
}, { shouldMockEvents: true });

await import('../src/main');
