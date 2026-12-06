// Theme files: `themes/<name>.txt` in the app config folder. The app only lists, reads and installs them; parsing is done in the UI.
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

const EXTENSION: &str = ".txt";

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("themes"))
}

/// A theme name is a plain file name stem: no separators, no leading dot, no characters Windows forbids.
fn valid_name(name: &str) -> bool {
  !name.is_empty()
    && name.chars().count() <= 64
    && !name.starts_with('.')
    && !name.ends_with(' ')
    && !name.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c))
}

fn file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
  if !valid_name(name) {
    return Err(format!("{name}: invalid theme name"));
  }
  Ok(dir(app)?.join(format!("{name}{EXTENSION}")))
}

/// Names of the available themes, sorted.
#[tauri::command]
pub fn themes_list(app: AppHandle) -> Result<Vec<String>, String> {
  let Ok(entries) = fs::read_dir(dir(&app)?) else { return Ok(Vec::new()) };
  let mut names: Vec<String> = entries
    .filter_map(|e| e.ok())
    .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
    .filter_map(|e| e.file_name().into_string().ok())
    .filter_map(|n| n.strip_suffix(EXTENSION).map(str::to_owned))
    .filter(|n| valid_name(n))
    .collect();
  names.sort_by_key(|n| n.to_lowercase());
  Ok(names)
}

#[tauri::command]
pub fn theme_read(app: AppHandle, name: String) -> Result<String, String> {
  let target = file(&app, &name)?;
  fs::read_to_string(&target).map_err(|e| format!("{}: {e}", target.display()))
}

/// Writes a built-in theme as a template for the user to copy; an existing file is never overwritten.
#[tauri::command]
pub fn theme_install(app: AppHandle, name: String, text: String) -> Result<(), String> {
  let target = file(&app, &name)?;
  if target.exists() {
    return Ok(());
  }
  fs::create_dir_all(dir(&app)?).map_err(|e| e.to_string())?;
  crate::doc_root::write_atomic(&target, text.as_bytes()).map_err(|e| format!("{}: {e}", target.display()))
}

/// Opens the themes folder in the file manager.
#[tauri::command]
pub fn themes_dir_open(app: AppHandle) -> Result<(), String> {
  let folder = dir(&app)?;
  fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
  app.opener().open_path(folder.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  #[test]
  fn theme_names_are_plain_file_names() {
    for ok in ["Light", "My dark 2", "Tmavé"] {
      assert!(super::valid_name(ok), "{ok}");
    }
    for bad in ["", ".hidden", "a/b", "..\\x", "a:b", "trailing ", "x\u{0}y", &"n".repeat(65)] {
      assert!(!super::valid_name(bad), "{bad:?}");
    }
  }
}
