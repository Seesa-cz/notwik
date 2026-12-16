// Search index cache in the OS app cache folder, one file per DocRoot. The content is opaque to Rust.
use std::{fs, path::PathBuf};
use tauri::AppHandle;

/// FNV-1a: stable across builds, unlike the standard hasher.
fn file_name(doc_root: &str) -> String {
  let hash = doc_root.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3));
  format!("index-{hash:016x}.json")
}

fn file(_app: &AppHandle, doc_root: &str) -> Result<PathBuf, String> {
  Ok(crate::paths::paths()?.cache.join(file_name(doc_root)))
}

#[tauri::command]
pub async fn index_load(app: AppHandle, doc_root: String) -> Result<Option<String>, String> {
  let target = file(&app, &doc_root)?;
  // No cache yet (or an unreadable one) only means the index is built from scratch.
  tauri::async_runtime::spawn_blocking(move || fs::read_to_string(target).ok()).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn index_save(app: AppHandle, doc_root: String, data: String) -> Result<(), String> {
  let target = file(&app, &doc_root)?;
  tauri::async_runtime::spawn_blocking(move || {
    if let Some(dir) = target.parent() {
      fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::doc_root::write_atomic(&target, data.as_bytes()).map_err(|e| format!("{}: {e}", target.display()))
  }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  #[test]
  fn names_depend_on_the_doc_root() {
    assert_eq!(super::file_name(""), "index-cbf29ce484222325.json");
    assert_ne!(super::file_name("/a/docroot"), super::file_name("/b/docroot"));
  }
}
