// The core reads and sanitizes HTML with the DOM (browser in the app); outside a browser jsdom provides it. Import this module first.
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('');
for (const name of ['window', 'document', 'DOMParser', 'Node', 'Element', 'HTMLElement', 'NodeFilter'] as const) {
  if (!(name in globalThis)) Object.defineProperty(globalThis, name, { value: name === 'window' ? window : (window as never)[name], configurable: true, writable: true });
}
