// The app's backend commands (the Tauri `invoke` names, D70) implemented for the web server. Arguments and results have the shapes
// of the Rust commands in app/src-tauri/src; commands of desktop-only features answer with an error the app shows as a message.
import { assetsDirFor, basename, isDocumentPath, isHiddenName, isTrashPath, moveToTrash, normalizeDocRootPath, type Storage } from '@notwik/core';
import type { IndexCache, NotwikTools } from '@notwik/mcp/tools';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { UserSettingsStore } from './user-settings';

/** The name the app shows for the one shared DocRoot; it is also what `doc_root_open` and `settings_doc_root` answer. */
export const DOC_ROOT_LABEL = 'DocRoot';

export interface CommandContext {
  user: string;
  storage: Storage;
  tools: NotwikTools;
  settings: UserSettingsStore;
  /** Folder of the theme files, shared by all users. */
  themesDir: string;
  /** File of the note index cache. */
  indexFile: string;
  /** The server has a semantic search service; `semanticReady` asks whether it answers. */
  semantic: { configured: boolean; ready(): Promise<boolean> };
  now?: () => Date;
}

export class CommandError extends Error {}

type Args = Record<string, unknown>;
type Command = (args: Args, ctx: CommandContext) => Promise<unknown> | unknown;

const str = (args: Args, name: string): string => {
  const value = args[name];
  if (typeof value !== 'string') throw new CommandError(`${name}: text expected`);
  return value;
};
const path = (args: Args, name = 'path') => normalizeDocRootPath(str(args, name));
const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
const desktopOnly = (what: string) => () => { throw new CommandError(`${what} is not available in the web version`); };

function themeFile(dir: string, name: unknown): string {
  if (typeof name !== 'string' || !/^[^/\\.][^/\\]{0,99}$/.test(name)) throw new CommandError(`not a theme name: ${String(name)}`);
  return join(dir, `${name}.txt`);
}

const indexWrites = new Map<string, Promise<void>>();

function writeIndexAtomic(file: string, data: string): Promise<void> {
  const prev = indexWrites.get(file) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    await mkdir(dirname(file), { recursive: true });
    const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temp, data, 'utf8');
    await rename(temp, file);
  });
  indexWrites.set(file, next);
  return next;
}

export function fileIndexCache(file: string): IndexCache {
  return {
    load: () => readFile(file, 'utf8').catch(() => null),
    save: (data: string) => writeIndexAtomic(file, data),
  };
}

export const commands: Record<string, Command> = {
  // DocRoot: one folder for everybody; the app's choice of a folder is ignored.
  doc_root_open: () => DOC_ROOT_LABEL,
  // With the trash: the app leaves it out of the tree and the index and shows it in the Trash dialog (T149, T153).
  doc_root_list: (_a, c) => c.storage.list(),
  doc_root_read: (a, c) => c.storage.readText(path(a)),
  doc_root_write: (a, c) => c.storage.writeText(path(a), str(a, 'content'), typeof a.expected === 'string' ? a.expected : undefined),
  doc_root_copy: (a, c) => c.storage.copy(path(a, 'from'), path(a, 'to')),
  doc_root_mkdir: (a, c) => c.storage.mkdir(path(a)),
  doc_root_rename: (a, c) => c.storage.rename(path(a, 'from'), path(a, 'to')),
  // There is no OS trash on the server: removed entries keep their place below .notwik-trash/<time>/, like MCP deletes.
  doc_root_remove: async (a, c) => {
    const target = path(a);
    // Emptying the trash (or a part of it) erases for good.
    if (isTrashPath(target)) return c.storage.remove(target);
    const entries = await c.storage.list();
    if (!entries.some((e) => e.path === target)) {
      // The app removes a note's assets folder after the note; it went into the trash with the note already.
      if (isHiddenName(basename(target), 'dir')) return;
      throw new CommandError(`${target}: not found`);
    }
    const assets = assetsDirFor(target);
    const withAssets = isDocumentPath(target) && entries.some((e) => e.kind === 'dir' && e.path === assets);
    await moveToTrash(c.storage, withAssets ? [target, assets] : [target], c.user, (c.now ?? (() => new Date()))());
  },
  // Changes reach every browser through /api/events.
  doc_root_watch: () => null,
  doc_root_unwatch: () => null,

  settings_doc_root: () => DOC_ROOT_LABEL,
  settings_set_doc_root: () => null,
  settings_author: async (_a, c) => (await c.settings.get(c.user)).author ?? c.user,
  settings_set_author: (a, c) => c.settings.update(c.user, (s) => { s.author = str(a, 'author').trim(); }),
  settings_tabs: async (_a, c) => (await c.settings.get(c.user)).tabs ?? { tabs: [], active: null, side: null },
  settings_set_tabs: (a, c) => c.settings.update(c.user, (s) => {
    const tabs = Array.isArray(a.tabs) ? a.tabs.filter((t): t is string => typeof t === 'string') : [];
    const optional = (v: unknown) => (typeof v === 'string' ? v : null);
    s.tabs = { tabs, active: optional(a.active), side: optional(a.side) };
  }),
  settings_autosave: async (_a, c) => (await c.settings.get(c.user)).autosave ?? { enabled: false, seconds: 2 },
  settings_set_autosave: (a, c) => c.settings.update(c.user, (s) => { s.autosave = { enabled: a.enabled === true, seconds: clamp(a.seconds, 1, 600, 2) }; }),
  settings_navigation: async (_a, c) => (await c.settings.get(c.user)).navigation ?? { width: 280, collapsed: false },
  settings_set_navigation: (a, c) => c.settings.update(c.user, (s) => { s.navigation = { width: clamp(a.width, 200, 600, 280), collapsed: a.collapsed === true }; }),
  settings_tag_sort: async (_a, c) => ((await c.settings.get(c.user)).tagSort === 'count' ? 'count' : 'name'),
  settings_set_tag_sort: (a, c) => c.settings.update(c.user, (s) => { s.tagSort = a.sort === 'count' ? 'count' : 'name'; }),
  settings_theme: async (_a, c) => (await c.settings.get(c.user)).theme ?? null,
  settings_set_theme: (a, c) => c.settings.update(c.user, (s) => { s.theme = str(a, 'name'); }),
  settings_language: async (_a, c) => ((await c.settings.get(c.user)).language === 'en' ? 'en' : 'cs'),
  settings_set_language: (a, c) => c.settings.update(c.user, (s) => { s.language = a.language === 'en' ? 'en' : 'cs'; }),
  // Update checks are desktop-only (D75); keeping no-op commands preserves full IPC parity.
  settings_check_updates: () => false,
  settings_set_check_updates: () => null,

  // Services run on the server: semantic search is on when the server has the service, MCP is always on at /mcp.
  settings_semantic: (_a, c) => ({ enabled: c.semantic.configured, executable: '' }),
  settings_set_semantic: () => null,
  settings_mcp: () => ({ enabled: false, port: 0, writeDir: '.', usageLog: false, usageLogPath: '', requireToken: false }),
  settings_set_mcp: () => null,
  services_status: async (_a, c) => ({
    semantic: !c.semantic.configured ? { state: 'off', detail: '' }
      : (await c.semantic.ready()) ? { state: 'running', detail: '' } : { state: 'failed', detail: 'the semantic service does not answer yet' },
    mcp: { state: 'off', detail: '' },
  }),
  // The browser reaches the service only through the server's proxy, which adds the service token.
  semantic_connection: (_a, c) => (c.semantic.configured ? { url: '/api/semantic', token: 'web' } : null),
  semantic_install: desktopOnly('Installing semantic search'),
  semantic_install_status: () => ({ state: 'idle', detail: '' }),
  mcp_usage_log_default: () => '',

  themes_list: async (_a, c) => {
    const names = await readdir(c.themesDir).catch(() => [] as string[]);
    return names.filter((n) => n.endsWith('.txt')).map((n) => n.slice(0, -4)).sort();
  },
  theme_read: (a, c) => readFile(themeFile(c.themesDir, a.name), 'utf8'),
  // Like the desktop command, an existing file is kept: a user's edits are never replaced by the template.
  theme_install: async (a, c) => {
    await mkdir(c.themesDir, { recursive: true });
    await writeFile(themeFile(c.themesDir, a.name), str(a, 'text'), { encoding: 'utf8', flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e;
    });
  },
  themes_dir_open: desktopOnly('Opening the themes folder'),
  // No app folders to show: the settings dialog leaves out its Locations section.
  paths_info: () => null,
  paths_open: desktopOnly('App folders'),

  // The server keeps and persists the shared NoteIndex in NotwikTools; browsers read it and never overwrite it.
  index_load: (_a, c) => c.tools.serializedIndex(),
  index_save: () => null,
  index_rebuild: async (_a, c) => { await c.tools.reindex(); return c.tools.serializedIndex(); },

  // Self-test and dropped OS files are desktop features.
  load_note: () => null,
  read_dropped_image: desktopOnly('Dropping files from the system'),
};

/** Runs command `name`; unknown names and wrong arguments are a CommandError. */
export async function runCommand(name: string, args: Args, ctx: CommandContext): Promise<unknown> {
  const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!command) throw new CommandError(`unknown command: ${name}`);
  return (await command(args, ctx)) ?? null;
}
