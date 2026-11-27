// App settings kept in the OS app config folder: currently only the last opened vault.
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct Settings {
  vault: Option<String>,
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("settings.json"))
}

#[tauri::command]
pub fn settings_vault(app: AppHandle) -> Result<Option<String>, String> {
  // A missing or damaged file just means no remembered vault.
  let text = fs::read_to_string(file(&app)?).unwrap_or_default();
  Ok(serde_json::from_str::<Settings>(&text).unwrap_or_default().vault)
}

#[tauri::command]
pub fn settings_set_vault(app: AppHandle, path: String) -> Result<(), String> {
  let target = file(&app)?;
  if let Some(dir) = target.parent() {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  }
  let text = serde_json::to_string_pretty(&Settings { vault: Some(path) }).map_err(|e| e.to_string())?;
  fs::write(&target, text).map_err(|e| format!("{}: {e}", target.display()))
}
