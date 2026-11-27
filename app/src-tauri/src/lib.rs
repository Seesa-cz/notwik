// Tauri commands: load the note given on the command line, read/write files, finish self-test.
mod vault;

use std::{env, fs};

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadedNote {
  path: String,
  content: String,
  selftest_out: Option<String>,
}

#[tauri::command]
fn load_note() -> Result<LoadedNote, String> {
  let path = env::args().nth(1).ok_or("usage: notwik <note.html>")?;
  let content = fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))?;
  Ok(LoadedNote { path, content, selftest_out: env::var("NOTWIK_SELFTEST").ok() })
}

#[tauri::command]
fn read_note(path: String) -> Result<String, String> {
  fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn write_note(path: String, content: String) -> Result<(), String> {
  fs::write(&path, content).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn selftest_finish(app: tauri::AppHandle, report: String, ok: bool) {
  println!("{report}");
  app.exit(if ok { 0 } else { 1 });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .manage(vault::VaultState::default())
    .invoke_handler(tauri::generate_handler![
      load_note,
      read_note,
      write_note,
      selftest_finish,
      vault::vault_open,
      vault::vault_list,
      vault::vault_read,
      vault::vault_write,
      vault::vault_mkdir,
      vault::vault_rename,
      vault::vault_remove,
      vault::vault_watch,
      vault::vault_unwatch,
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
