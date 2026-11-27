// Public API of the notwik core module (no Tauri dependency, D1).
export { splitNote, joinNote, type NoteParts } from './note';
export { sanitizeBody } from './sanitize';
export { canonical, diffLines, diffHtml } from './normalize';
