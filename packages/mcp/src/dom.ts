// The core validates HTML writes and edits dev notes with the DOM (browser in the app); outside a browser jsdom provides it,
// loaded lazily on the first write so startup, fulltext indexing, semantic sync and read-only serving never load jsdom.
let ready: Promise<void> | null = null;

export function ensureDom(): Promise<void> {
  if ('window' in globalThis && 'DOMParser' in globalThis) return Promise.resolve();
  ready ??= import('jsdom').then(({ JSDOM }) => {
    const { window } = new JSDOM('');
    for (const name of ['window', 'document', 'DOMParser', 'Node', 'Element', 'HTMLElement', 'NodeFilter'] as const) {
      if (!(name in globalThis)) {
        Object.defineProperty(globalThis, name, {
          value: name === 'window' ? window : (window as never)[name],
          configurable: true,
          writable: true,
        });
      }
    }
  });
  return ready;
}
