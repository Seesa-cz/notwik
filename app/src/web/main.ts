// Entry of the web version: the Tauri stand-in first, then the normal app entry.
import { installShim } from './shim';

installShim();
await import('../main');
