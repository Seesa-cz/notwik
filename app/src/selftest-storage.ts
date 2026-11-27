// Self-test of LocalFsStorage inside the native webview (run with NOTWIK_SELFTEST); exercises Tauri wiring on each OS.
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { newNoteDocument, type StorageChange } from '@notwik/core';
import { LocalFsStorage } from './storage/local-fs';

export interface StepResult { step: string; ok: boolean; detail?: string }

export async function storageSelfTest(root: string): Promise<StepResult[]> {
  const results: StepResult[] = [];
  const step = async (name: string, fn: () => Promise<boolean | string>) => {
    try {
      const r = await fn();
      results.push(r === true ? { step: name, ok: true } : { step: name, ok: false, detail: String(r) });
    } catch (e) {
      results.push({ step: name, ok: false, detail: String(e) });
    }
  };
  const expectError = async (fn: () => Promise<unknown>) => {
    try { await fn(); return 'no error'; } catch { return true; }
  };

  const vault = await LocalFsStorage.open(root, true);
  const doc = newNoteDocument('Self-test', ['selftest']);
  const changes: StorageChange[] = [];
  const unwatch = await vault.watch((c) => changes.push(c));

  await step('write + read', async () => {
    await vault.writeText('dir/Note.html', doc);
    return (await vault.readText('dir/Note.html')) === doc || 'content differs';
  });
  await step('list', async () => {
    const paths = (await vault.list()).map((e) => `${e.kind}:${e.path}`);
    return JSON.stringify(paths) === JSON.stringify(['dir:dir', 'file:dir/Note.html']) || paths.join(', ');
  });
  await step('watch reports changes', async () => {
    await vault.writeText('watched.html', doc);
    for (let i = 0; i < 40 && !changes.some((c) => c.paths.includes('watched.html')); i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    return changes.some((c) => c.paths.includes('watched.html')) || `events: ${JSON.stringify(changes)}`;
  });
  await step('rename', async () => {
    await vault.rename('dir/Note.html', 'sub/Renamed.html');
    return (await vault.readText('sub/Renamed.html')) === doc || 'content differs';
  });
  await step('rename onto existing fails', () => expectError(() => vault.rename('watched.html', 'sub/Renamed.html')));
  await step('remove folder', async () => {
    await vault.remove('sub');
    return !(await vault.list()).some((e) => e.path.startsWith('sub')) || 'sub still listed';
  });
  await step('reading raises no change events', async () => {
    await new Promise((r) => setTimeout(r, 300));
    const before = changes.length;
    await vault.list();
    await vault.readText('watched.html');
    await new Promise((r) => setTimeout(r, 300));
    return changes.length === before || JSON.stringify(changes.slice(before));
  });
  await step('binary asset is stored and served to the webview', async () => {
    // 1x1 transparent GIF.
    const gif = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0));
    await vault.writeBinary('n x.assets/p č.gif', gif);
    const image = new Image();
    image.src = `${convertFileSrc('', 'vault')}${encodeURIComponent('n x.assets')}/${encodeURIComponent('p č.gif')}`;
    await image.decode();
    return (image.naturalWidth === 1) || `width ${image.naturalWidth}`;
  });
  await step('existing binary file is not overwritten', () => expectError(() => vault.writeBinary('n x.assets/p č.gif', new Uint8Array([0]))));
  await step('blob URL can be read under the CSP', async () => {
    const url = URL.createObjectURL(new Blob(['abc'], { type: 'image/png' }));
    return (await (await fetch(url)).blob()).size === 3 || 'wrong size';
  });
  await step('dropped file reader refuses non-images', () => expectError(() => invoke('read_dropped_image', { uri: 'file:///etc/hostname' })));
  await step('Rust rejects path outside vault', () => expectError(() => invoke('vault_read', { path: '../outside.txt' })));
  await step('Rust rejects absolute path', () => expectError(() => invoke('vault_read', { path: '/etc/hosts' })));
  await step('cannot remove vault root', () => expectError(() => invoke('vault_remove', { path: '' })));

  unwatch();
  return results;
}
