// Update check at startup (T169): the latest GitHub release of notwik against the version of this build. Only tells the user;
// downloading and installing stay manual.
export const RELEASES_API = 'https://api.github.com/repos/Seesa-cz/notwik/releases/latest';

export interface Release { version: string; url: string }

/** "v1.2.3" or "1.2.3" as numbers; null for anything else (pre-release suffixes included). */
function parse(version: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  return m ? m.slice(1).map(Number) : null;
}

/** True when `candidate` is a higher x.y.z than `current`. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parse(candidate);
  const b = parse(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** The latest release when it is newer than `current`; null when it is not, when there is none, or when GitHub cannot be reached. */
export async function newerRelease(current: string, fetchImpl: typeof fetch = fetch): Promise<Release | null> {
  try {
    const init: RequestInit = { headers: { accept: 'application/vnd.github+json' } };
    if (fetchImpl === fetch && typeof AbortSignal?.timeout === 'function') init.signal = AbortSignal.timeout(5000);
    const r = await fetchImpl(RELEASES_API, init);
    if (!r.ok) return null;
    const body = (await r.json()) as { tag_name?: unknown; html_url?: unknown };
    const tag = typeof body.tag_name === 'string' ? body.tag_name : '';
    const url = typeof body.html_url === 'string' && body.html_url.startsWith('https://github.com/') ? body.html_url : '';
    return url && isNewer(tag, current) ? { version: tag.replace(/^v/, ''), url } : null;
  } catch {
    return null;
  }
}
