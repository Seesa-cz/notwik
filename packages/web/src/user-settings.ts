// Settings of one portal user (T126): what the desktop app keeps in its settings.json, minus the machine-wide parts (DocRoot, services).
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface UserSettings {
  author?: string;
  autosave?: { enabled: boolean; seconds: number };
  navigation?: { width: number; collapsed: boolean };
  tagSort?: 'name' | 'count';
  theme?: string | null;
  language?: 'cs' | 'en';
  tabs?: { tabs: string[]; active: string | null; side: string | null };
}

/** A file name for any user name: the portal passes what ISE accepted, which may hold '\' or '@'. */
export const userFileName = (user: string) => `${encodeURIComponent(user).replace(/\./g, '%2E')}.json`;

export class UserSettingsStore {
  /** One load per user for all callers: two objects read side by side would each lose the other's change (T204). */
  private cache = new Map<string, Promise<UserSettings>>();
  private writing = new Map<string, Promise<void>>();

  constructor(private readonly dir: string) {}

  get(user: string): Promise<UserSettings> {
    let settings = this.cache.get(user);
    if (!settings) {
      settings = readFile(join(this.dir, userFileName(user)), 'utf8').then((text) => JSON.parse(text) as UserSettings, (e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw e;
        return {};
      }).catch((e: unknown) => {
        this.cache.delete(user); // The next call tries again.
        throw e;
      });
      this.cache.set(user, settings);
    }
    return settings;
  }

  /** Changes the settings of `user` and writes them; writes of one user run one after another. */
  async update(user: string, change: (settings: UserSettings) => void): Promise<void> {
    const settings = await this.get(user);
    change(settings);
    const text = JSON.stringify(settings, null, 2);
    const target = join(this.dir, userFileName(user));
    const next = (this.writing.get(user) ?? Promise.resolve()).catch(() => {}).then(async () => {
      await mkdir(this.dir, { recursive: true });
      await writeFile(`${target}.tmp`, text, 'utf8');
      await rename(`${target}.tmp`, target);
    });
    this.writing.set(user, next);
    await next;
  }
}
