// Web version (T126, D70): stands in for the Tauri internals, so the app runs unchanged in the browser. Commands go to the server
// (POST /api/invoke/<cmd>), DocRoot changes come back as server-sent events and are turned into the app's Tauri event.
import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';

const HEADERS = { 'x-requested-with': 'notwik' };

/** The portal session has ended: the portal redirects requests to its login page (fetch follows it), the server answers 401. */
export function signedOut(response: Response): boolean {
  if (response.status !== 401 && !(response.redirected && new URL(response.url).pathname.startsWith('/_auth/'))) return false;
  // The login page brings the user back here.
  location.href = `/_auth/login?next=${encodeURIComponent(location.pathname)}`;
  return true;
}

/** Errors of Tauri commands are plain text; the server answers failures the same way. */
async function answer(response: Response): Promise<unknown> {
  if (signedOut(response)) throw 'signed out';
  if (!response.ok) throw (await response.text()) || `HTTP ${response.status}`;
  return response.json();
}

async function call(cmd: string, args: unknown): Promise<unknown> {
  switch (cmd) {
    case 'app_restart':
      location.reload();
      return null;
    case 'plugin:opener|open_url':
      window.open(String((args as { url: string }).url), '_blank', 'noopener');
      return null;
  }
  return answer(await fetch(`/api/invoke/${encodeURIComponent(cmd)}`, {
    method: 'POST', headers: { ...HEADERS, 'content-type': 'application/json' }, body: JSON.stringify(args ?? {}),
  }));
}

export function installShim(): void {
  mockWindows('main');
  mockIPC((cmd, args) => call(cmd, args), { shouldMockEvents: true });
  const internals = (window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__;
  const invoke = internals.invoke as (cmd: string, args?: unknown, options?: { headers?: Record<string, string> }) => Promise<unknown>;
  // A binary write carries its path in a header, which the mock handler does not get.
  internals.invoke = async (cmd: string, args?: unknown, options?: { headers?: Record<string, string> }) => {
    if (cmd !== 'doc_root_write_binary') return invoke(cmd, args, options);
    return answer(await fetch('/api/invoke/doc_root_write_binary', {
      method: 'POST', headers: { ...HEADERS, 'content-type': 'application/octet-stream', 'x-path': options?.headers?.['x-path'] ?? '' }, body: args as Uint8Array<ArrayBuffer>,
    }));
  };
  // The app builds image URLs from the DocRoot URL (convertFileSrc('', 'docroot')).
  internals.convertFileSrc = (path: string) => `${location.origin}/docroot/${path.split('/').map(encodeURIComponent).join('/')}`;

  listenForChanges(false);
}

const RECONNECT_MS = 5000;

/** `again`: the connection was lost before, so changes may have been missed and the app reads the DocRoot again (T204). */
function listenForChanges(again: boolean): void {
  const events = new EventSource('/api/events');
  events.addEventListener('open', () => {
    if (again) void emit('doc-root-change', { kind: 'other', paths: [] });
    again = true;
  });
  events.addEventListener('doc-root-change', (e) => void emit('doc-root-change', JSON.parse((e as MessageEvent<string>).data)));
  events.addEventListener('error', () => {
    // The browser reconnects by itself, except after an error answer (the proxy while the server restarts).
    if (events.readyState === EventSource.CLOSED) setTimeout(() => listenForChanges(true), RECONNECT_MS);
  });
}
