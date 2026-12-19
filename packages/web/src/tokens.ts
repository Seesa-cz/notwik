// Access tokens of the MCP endpoint (T126, D70): per user, with an optional expiry. Only the sha256 of a token is stored;
// the token itself is shown once, when it is created.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface TokenInfo {
  id: string;
  name: string;
  /** ISO timestamps; `expires` null = valid until deleted. */
  created: string;
  expires: string | null;
}

interface StoredToken extends TokenInfo {
  user: string;
  hash: string;
}

/** Validity choices offered by the dialog; null = no expiry. */
export const TOKEN_DAYS = [30, 90, 365, null] as const;

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
const info = ({ id, name, created, expires }: StoredToken): TokenInfo => ({ id, name, created, expires });

export class TokenStore {
  /** One load for all callers: two lists read side by side would each lose the other's change (T204). */
  private tokens: Promise<StoredToken[]> | null = null;
  /** Writes one after another, so that two quick changes never lose one of them. */
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly file: string, private readonly now: () => Date = () => new Date()) {}

  private load(): Promise<StoredToken[]> {
    this.tokens ??= readFile(this.file, 'utf8').then((text) => JSON.parse(text) as StoredToken[], (e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
      return [];
    }).catch((e: unknown) => {
      this.tokens = null; // The next call tries again.
      throw e;
    });
    return this.tokens;
  }

  private async save(): Promise<void> {
    const text = JSON.stringify(await this.load(), null, 2);
    this.writing = this.writing.catch(() => {}).then(async () => {
      await mkdir(dirname(this.file), { recursive: true });
      const temp = `${this.file}.tmp`;
      await writeFile(temp, text, { encoding: 'utf8', mode: 0o600 });
      await rename(temp, this.file);
    });
    return this.writing;
  }

  async list(user: string): Promise<TokenInfo[]> {
    return (await this.load()).filter((t) => t.user === user).map(info);
  }

  /** A new token for `user`; `days` null = no expiry. The returned `token` is not kept anywhere. */
  async create(user: string, name: string, days: number | null): Promise<TokenInfo & { token: string }> {
    const clean = name.trim();
    if (!clean) throw new Error('the token needs a name');
    if (clean.length > 100) throw new Error('the name is longer than 100 characters');
    if (days !== null && !(TOKEN_DAYS as readonly (number | null)[]).includes(days)) throw new Error(`validity must be one of ${TOKEN_DAYS.join(', ')}`);
    const tokens = await this.load();
    if (tokens.some((t) => t.user === user && t.name.toLowerCase() === clean.toLowerCase())) throw new Error(`a token named "${clean}" exists already`);
    const token = `nwk_${randomBytes(32).toString('base64url')}`;
    const now = this.now();
    const stored: StoredToken = {
      id: randomUUID(), user, name: clean, hash: hashOf(token), created: now.toISOString(),
      expires: days === null ? null : new Date(now.getTime() + days * 86_400_000).toISOString(),
    };
    tokens.push(stored);
    await this.save();
    return { ...info(stored), token };
  }

  /** Deletes a token of `user`; false when there is none with that id. */
  async remove(user: string, id: string): Promise<boolean> {
    const tokens = await this.load();
    const index = tokens.findIndex((t) => t.user === user && t.id === id);
    if (index < 0) return false;
    tokens.splice(index, 1);
    await this.save();
    return true;
  }

  /** The user of a valid, unexpired token, or null. */
  async verify(token: string): Promise<string | null> {
    if (!token.startsWith('nwk_')) return null;
    const hash = hashOf(token);
    const found = (await this.load()).find((t) => t.hash === hash);
    if (!found) return null;
    if (found.expires && Date.parse(found.expires) <= this.now().getTime()) return null;
    return found.user;
  }
}
