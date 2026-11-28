// App settings kept in the OS app config folder: last opened DocRoot and default note author.
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct Settings {
  // The alias reads settings written before the rename.
  #[serde(alias = "vault")]
  doc_root: Option<String>,
  author: Option<String>,
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("settings.json"))
}

fn load(app: &AppHandle) -> Result<Settings, String> {
  // A missing or damaged file just means nothing is remembered.
  let text = fs::read_to_string(file(app)?).unwrap_or_default();
  Ok(serde_json::from_str(&text).unwrap_or_default())
}

/** Changes one setting and keeps the others. */
fn update(app: &AppHandle, change: impl FnOnce(&mut Settings)) -> Result<(), String> {
  let mut settings = load(app)?;
  change(&mut settings);
  let target = file(app)?;
  if let Some(dir) = target.parent() {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  }
  let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
  fs::write(&target, text).map_err(|e| format!("{}: {e}", target.display()))
}

#[tauri::command]
pub fn settings_doc_root(app: AppHandle) -> Result<Option<String>, String> {
  Ok(load(&app)?.doc_root)
}

#[tauri::command]
pub fn settings_set_doc_root(app: AppHandle, path: String) -> Result<(), String> {
  update(&app, |s| s.doc_root = Some(path))
}

#[tauri::command]
pub fn settings_author(app: AppHandle) -> Result<Option<String>, String> {
  Ok(load(&app)?.author)
}

#[tauri::command]
pub fn settings_set_author(app: AppHandle, author: String) -> Result<(), String> {
  update(&app, |s| s.author = Some(author))
}
