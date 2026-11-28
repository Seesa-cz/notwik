// Search index cache in the OS app cache folder, one file per DocRoot. The content is opaque to Rust.
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

/// FNV-1a: stable across builds, unlike the standard hasher.
fn file_name(doc_root: &str) -> String {
  let hash = doc_root.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3));
  format!("index-{hash:016x}.json")
}

fn file(app: &AppHandle, doc_root: &str) -> Result<PathBuf, String> {
  Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join(file_name(doc_root)))
}

#[tauri::command]
pub fn index_load(app: AppHandle, doc_root: String) -> Result<Option<String>, String> {
  // No cache yet (or an unreadable one) only means the index is built from scratch.
  Ok(fs::read_to_string(file(&app, &doc_root)?).ok())
}

#[tauri::command]
pub fn index_save(app: AppHandle, doc_root: String, data: String) -> Result<(), String> {
  let target = file(&app, &doc_root)?;
  if let Some(dir) = target.parent() {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  }
  let tmp = target.with_extension("tmp");
  fs::write(&tmp, data).and_then(|()| fs::rename(&tmp, &target)).map_err(|e| format!("{}: {e}", target.display()))
}

#[cfg(test)]
mod tests {
  #[test]
  fn names_depend_on_the_doc_root() {
    assert_eq!(super::file_name(""), "index-cbf29ce484222325.json");
    assert_ne!(super::file_name("/a/docroot"), super::file_name("/b/docroot"));
  }
}
