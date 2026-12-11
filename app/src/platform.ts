// Which build is running: the desktop app (Tauri) or the web version behind netdock-portal (T126, D70).
export const WEB = import.meta.env.MODE === 'web';
