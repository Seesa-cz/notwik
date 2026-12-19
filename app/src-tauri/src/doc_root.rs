// Local DocRoot storage: path containment, atomic writes, recursive listing, change watching and image serving.
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher, event::ModifyKind};
use serde::Serialize;
use std::{
  fs, io,
  path::{Component, Path, PathBuf},
  sync::Mutex,
  time::UNIX_EPOCH,
};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;

const TMP_SUFFIX: &str = ".notwik-tmp";

#[derive(Default)]
pub struct DocRootState {
  root: Mutex<Option<PathBuf>>,
  watcher: Mutex<Option<RecommendedWatcher>>,
  /// The folder the user picked last in the system dialog (T203).
  chosen: Mutex<Option<String>>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
  pub path: String,
  pub kind: &'static str,
  pub size: u64,
  pub modified: u64,
}

#[derive(Serialize, Clone)]
pub struct Change {
  kind: &'static str,
  paths: Vec<String>,
}

fn err(e: impl std::fmt::Display) -> String {
  e.to_string()
}

/// Joins a DocRoot-relative path onto the root; only plain name components are accepted.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
  if rel.starts_with(['/', '\\']) {
    return Err(format!("absolute path not allowed: {rel}"));
  }
  let mut out = root.to_path_buf();
  for part in rel.split(['/', '\\']).filter(|p| !p.is_empty() && *p != ".") {
    let mut comps = Path::new(part).components();
    match (comps.next(), comps.next()) {
      (Some(Component::Normal(name)), None) if !part.contains(':') => out.push(name),
      _ => return Err(format!("invalid path component '{part}' in '{rel}'")),
    }
  }
  // Symlinks must not lead outside the DocRoot: check the nearest existing ancestor.
  let mut probe = out.as_path();
  while !probe.exists() {
    probe = probe.parent().ok_or_else(|| format!("path outside DocRoot: {rel}"))?;
  }
  let canon = probe.canonicalize().map_err(err)?;
  if !canon.starts_with(root) {
    return Err(format!("path outside DocRoot: {rel}"));
  }
  Ok(out)
}

fn to_rel(root: &Path, abs: &Path) -> Option<String> {
  let rel = abs.strip_prefix(root).ok()?;
  let parts: Vec<String> = rel.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
  Some(parts.join("/"))
}

pub fn open_root(root: &str, create: bool) -> Result<PathBuf, String> {
  if create {
    fs::create_dir_all(root).map_err(err)?;
  }
  let canon = Path::new(root).canonicalize().map_err(|e| format!("{root}: {e}"))?;
  if !canon.is_dir() {
    return Err(format!("not a folder: {root}"));
  }
  Ok(canon)
}

pub fn list_all(root: &Path) -> Result<Vec<Entry>, String> {
  fn walk(root: &Path, dir: &Path, out: &mut Vec<Entry>) -> io::Result<()> {
    for item in fs::read_dir(dir)? {
      let item = item?;
      let meta = fs::symlink_metadata(item.path())?;
      let name = item.file_name().to_string_lossy().into_owned();
      if name.ends_with(TMP_SUFFIX) || meta.file_type().is_symlink() {
        continue;
      }
      let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
      let path = to_rel(root, &item.path()).unwrap_or(name);
      if meta.is_dir() {
        out.push(Entry { path, kind: "dir", size: 0, modified });
        walk(root, &item.path(), out)?;
      } else {
        out.push(Entry { path, kind: "file", size: meta.len(), modified });
      }
    }
    Ok(())
  }
  let mut out = Vec::new();
  walk(root, root, &mut out).map_err(err)?;
  out.sort_by(|a, b| a.path.cmp(&b.path));
  Ok(out)
}

pub fn read_text(root: &Path, rel: &str) -> Result<String, String> {
  fs::read_to_string(resolve(root, rel)?).map_err(|e| format!("{rel}: {e}"))
}

fn unique_tmp_path(target: &Path) -> PathBuf {
  let mut bytes = [0u8; 4];
  let _ = getrandom::fill(&mut bytes);
  let mut tmp = target.as_os_str().to_owned();
  tmp.push(format!(".{:02x}{:02x}{:02x}{:02x}{TMP_SUFFIX}", bytes[0], bytes[1], bytes[2], bytes[3]));
  PathBuf::from(tmp)
}

/// Writes through a uniquely named temporary file next to the target and renames it, so a crash or concurrent write never corrupts the file.
pub fn write_atomic(target: &Path, data: &[u8]) -> io::Result<()> {
  let tmp = unique_tmp_path(target);
  fs::write(&tmp, data)?;
  fs::rename(&tmp, target).inspect_err(|_| {
    let _ = fs::remove_file(&tmp);
  })
}

pub fn write_text(root: &Path, rel: &str, content: &str) -> Result<(), String> {
  let target = resolve(root, rel)?;
  if target == root {
    return Err("cannot write the DocRoot".into());
  }
  if let Some(parent) = target.parent() {
    fs::create_dir_all(parent).map_err(err)?;
  }
  write_atomic(&target, content.as_bytes()).map_err(|e| format!("{rel}: {e}"))
}

/// Like write_text, but fails unless the file still has the content `expected`; "" = it is missing or empty (T196).
pub fn write_text_over(root: &Path, rel: &str, content: &str, expected: &str) -> Result<(), String> {
  // One at a time, so that nothing of this app comes between the comparison and the write.
  static WRITING: Mutex<()> = Mutex::new(());
  let _one = WRITING.lock().map_err(err)?;
  let current = match fs::read_to_string(resolve(root, rel)?) {
    Err(e) if e.kind() == io::ErrorKind::NotFound => String::new(),
    other => other.map_err(|e| format!("{rel}: {e}"))?,
  };
  if current != expected {
    return Err(format!("{rel}: changed meanwhile by somebody else"));
  }
  write_text(root, rel, content)
}

/// Creates a binary file atomically; an existing file is never overwritten.
pub fn write_new(root: &Path, rel: &str, data: &[u8]) -> Result<(), String> {
  let target = resolve(root, rel)?;
  if target == root || target.exists() {
    return Err(format!("{rel}: already exists"));
  }
  if let Some(parent) = target.parent() {
    fs::create_dir_all(parent).map_err(err)?;
  }
  write_atomic(&target, data).map_err(|e| format!("{rel}: {e}"))
}

/// Copies a file atomically via fs::copy without buffering it into RAM; an existing target is never overwritten.
pub fn copy_file(root: &Path, from: &str, to: &str) -> Result<(), String> {
  let source = resolve(root, from)?;
  let target = resolve(root, to)?;
  if target == root || target.exists() {
    return Err(format!("{to}: already exists"));
  }
  if let Some(parent) = target.parent() {
    fs::create_dir_all(parent).map_err(err)?;
  }
  let tmp = unique_tmp_path(&target);
  fs::copy(&source, &tmp).map_err(|e| format!("{from}: {e}"))?;
  fs::rename(&tmp, &target).inspect_err(|_| {
    let _ = fs::remove_file(&tmp);
  }).map_err(|e| format!("{to}: {e}"))
}

/// MIME type of an image extension the app accepts (any case), or None.
pub fn image_mime(extension: &str) -> Option<&'static str> {
  match extension.to_ascii_lowercase().as_str() {
    "png" => Some("image/png"),
    "jpg" | "jpeg" => Some("image/jpeg"),
    "gif" => Some("image/gif"),
    "webp" => Some("image/webp"),
    "svg" => Some("image/svg+xml"),
    _ => None,
  }
}

/// Content and MIME type of an image inside the DocRoot; other files are not served to the webview.
pub fn read_image(root: &Path, rel: &str) -> Result<(Vec<u8>, &'static str), String> {
  let path = resolve(root, rel)?;
  let mime = image_mime(path.extension().and_then(|e| e.to_str()).unwrap_or(""))
    .ok_or_else(|| format!("not an image: {rel}"))?;
  Ok((fs::read(path).map_err(|e| format!("{rel}: {e}"))?, mime))
}

/// Handler of the 'docroot:' URL scheme: '<root>/<percent-encoded DocRoot path>'.
pub fn serve(state: &DocRootState, url_path: &str) -> tauri::http::Response<Vec<u8>> {
  let image = percent_encoding::percent_decode_str(url_path.trim_start_matches('/'))
    .decode_utf8()
    .map_err(err)
    .and_then(|rel| {
      let root = state.root.lock().map_err(err)?.clone().ok_or("no DocRoot open")?;
      read_image(&root, &rel)
    });
  let response = tauri::http::Response::builder().header("Cache-Control", "no-store");
  match image {
    Ok((data, mime)) => response.header("Content-Type", mime).body(data),
    Err(_) => response.status(404).body(Vec::new()),
  }
  .expect("static response headers")
}

/// Body = file content, header 'x-path' = percent-encoded DocRoot path.
#[tauri::command]
pub fn doc_root_write_binary(state: State<DocRootState>, request: tauri::ipc::Request) -> Result<(), String> {
  let header = request.headers().get("x-path").ok_or("missing x-path")?.to_str().map_err(err)?;
  let path = percent_encoding::percent_decode_str(header).decode_utf8().map_err(err)?.into_owned();
  let root = current_root(&state)?;
  match request.body() {
    tauri::ipc::InvokeBody::Raw(data) => write_new(&root, &path, data),
    // The postMessage fallback of the IPC sends bytes as a JSON array.
    tauri::ipc::InvokeBody::Json(value) => {
      let data: Vec<u8> = serde_json::from_value(value.clone()).map_err(err)?;
      write_new(&root, &path, &data)
    }
  }
}

pub fn mkdir(root: &Path, rel: &str) -> Result<(), String> {
  fs::create_dir_all(resolve(root, rel)?).map_err(|e| format!("{rel}: {e}"))
}

pub fn rename(root: &Path, from: &str, to: &str) -> Result<(), String> {
  let src = resolve(root, from)?;
  let dst = resolve(root, to)?;
  if !src.exists() {
    return Err(format!("{from}: not found"));
  }
  // A case-only rename (a.html → A.html) hits the same file on Windows; allow it.
  let same_ignoring_case = src.to_string_lossy().to_lowercase() == dst.to_string_lossy().to_lowercase();
  if dst.exists() && !same_ignoring_case {
    return Err(format!("{to}: already exists"));
  }
  if let Some(parent) = dst.parent() {
    fs::create_dir_all(parent).map_err(err)?;
  }
  fs::rename(&src, &dst).map_err(|e| format!("{from} → {to}: {e}"))
}

/// Resolves an existing entry that may be deleted (anything inside the DocRoot, never the root).
pub fn removable(root: &Path, rel: &str) -> Result<PathBuf, String> {
  let target = resolve(root, rel)?;
  if target == root {
    return Err("cannot remove the DocRoot".into());
  }
  fs::symlink_metadata(&target).map_err(|e| format!("{rel}: {e}"))?;
  Ok(target)
}

/// Moves a file or folder to the OS trash (D15).
pub fn remove(root: &Path, rel: &str) -> Result<(), String> {
  trash::delete(removable(root, rel)?).map_err(|e| format!("{rel}: {e}"))
}

/// The open DocRoot as the settings keep it.
pub fn open_path(state: &DocRootState) -> Option<String> {
  Some(state.root.lock().ok()?.as_ref()?.to_string_lossy().into_owned())
}

fn current_root(state: &State<DocRootState>) -> Result<PathBuf, String> {
  state.root.lock().map_err(err)?.clone().ok_or_else(|| "no DocRoot open".to_string())
}

/// Asks for a folder in the system dialog; the window cannot name one itself, so a script in it cannot reach other folders (T203).
#[tauri::command]
pub async fn doc_root_choose(app: AppHandle, window: tauri::WebviewWindow, state: State<'_, DocRootState>, title: String) -> Result<Option<String>, String> {
  let dialog = app.dialog().file().set_title(title).set_parent(&window);
  let picked = blocking(move || dialog.blocking_pick_folder().map(|p| p.into_path().map_err(err)).transpose()).await?;
  let chosen = picked.map(|p| p.to_string_lossy().into_owned());
  if chosen.is_some() {
    *state.chosen.lock().map_err(err)? = chosen.clone();
  }
  Ok(chosen)
}

fn may_open(root: &str, chosen: Option<&str>, saved: Option<&str>, selftest: bool) -> bool {
  selftest || chosen == Some(root) || saved == Some(root)
}

/// Opens the folder picked in the dialog or the saved one; the self-test opens its own.
#[tauri::command]
pub fn doc_root_open(app: AppHandle, state: State<DocRootState>, root: String, create: bool) -> Result<String, String> {
  let chosen = state.chosen.lock().map_err(err)?.clone();
  if !may_open(&root, chosen.as_deref(), crate::settings::saved_doc_root(&app)?.as_deref(), std::env::var_os("NOTWIK_SELFTEST").is_some()) {
    return Err(format!("{root}: choose the folder in the dialog"));
  }
  let canon = open_root(&root, create)?;
  *state.watcher.lock().map_err(err)? = None;
  *state.root.lock().map_err(err)? = Some(canon.clone());
  Ok(canon.to_string_lossy().into_owned())
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(f).await.map_err(err)?
}

#[tauri::command]
pub async fn doc_root_list(state: State<'_, DocRootState>) -> Result<Vec<Entry>, String> {
  let root = current_root(&state)?;
  blocking(move || list_all(&root)).await
}

#[tauri::command]
pub async fn doc_root_read(state: State<'_, DocRootState>, path: String) -> Result<String, String> {
  let root = current_root(&state)?;
  blocking(move || read_text(&root, &path)).await
}

#[tauri::command]
pub async fn doc_root_write(state: State<'_, DocRootState>, path: String, content: String, expected: Option<String>) -> Result<(), String> {
  let root = current_root(&state)?;
  blocking(move || match expected {
    Some(expected) => write_text_over(&root, &path, &content, &expected),
    None => write_text(&root, &path, &content),
  })
  .await
}

#[tauri::command]
pub async fn doc_root_mkdir(state: State<'_, DocRootState>, path: String) -> Result<(), String> {
  let root = current_root(&state)?;
  blocking(move || mkdir(&root, &path)).await
}

#[tauri::command]
pub async fn doc_root_copy(state: State<'_, DocRootState>, from: String, to: String) -> Result<(), String> {
  let root = current_root(&state)?;
  blocking(move || copy_file(&root, &from, &to)).await
}

#[tauri::command]
pub async fn doc_root_rename(state: State<'_, DocRootState>, from: String, to: String) -> Result<(), String> {
  let root = current_root(&state)?;
  blocking(move || rename(&root, &from, &to)).await
}

#[tauri::command]
pub async fn doc_root_remove(state: State<'_, DocRootState>, path: String) -> Result<(), String> {
  let root = current_root(&state)?;
  blocking(move || remove(&root, &path)).await
}

/// Starts watching the open DocRoot; changes are emitted as "doc-root-change" events.
#[tauri::command]
pub fn doc_root_watch(app: AppHandle, state: State<DocRootState>) -> Result<(), String> {
  let root = current_root(&state)?;
  let event_root = root.clone();
  let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
    let Ok(event) = res else { return };
    // Reading and listing raise access events; reacting to them would loop.
    if matches!(event.kind, EventKind::Access(_)) {
      return;
    }
    let kind = match event.kind {
      EventKind::Create(_) => "created",
      EventKind::Modify(ModifyKind::Name(_)) => "renamed",
      EventKind::Modify(_) => "modified",
      EventKind::Remove(_) => "removed",
      _ => "other",
    };
    let paths: Vec<String> = event
      .paths
      .iter()
      .filter(|p| !p.to_string_lossy().ends_with(TMP_SUFFIX))
      .filter_map(|p| to_rel(&event_root, p))
      .collect();
    if !paths.is_empty() {
      let _ = app.emit("doc-root-change", Change { kind, paths });
    }
  })
  .map_err(err)?;
  watcher.watch(&root, RecursiveMode::Recursive).map_err(err)?;
  *state.watcher.lock().map_err(err)? = Some(watcher);
  Ok(())
}

#[tauri::command]
pub fn doc_root_unwatch(state: State<DocRootState>) -> Result<(), String> {
  *state.watcher.lock().map_err(err)? = None;
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn doc_root() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = open_root(dir.path().to_str().unwrap(), false).unwrap();
    (dir, root)
  }

  #[test]
  fn only_the_picked_or_the_saved_folder_opens() {
    assert!(may_open("/a", Some("/a"), None, false) && may_open("/a", None, Some("/a"), false) && may_open("/t", None, None, true));
    assert!(!may_open("/", Some("/a"), Some("/b"), false) && !may_open("/a/..", Some("/a"), None, false) && !may_open("", None, None, false));
  }

  #[test]
  fn copies_files_inside_the_doc_root_without_overwriting() {
    let (_d, root) = doc_root();
    write_text(&root, "a.assets/p.png", "x").unwrap();
    copy_file(&root, "a.assets/p.png", "b/c.assets/p.png").unwrap();
    assert_eq!(read_text(&root, "b/c.assets/p.png").unwrap(), "x");
    assert!(copy_file(&root, "a.assets/p.png", "b/c.assets/p.png").is_err());
    assert!(copy_file(&root, "../outside", "d").is_err());
    assert!(copy_file(&root, "a.assets/p.png", "../outside").is_err());
  }

  #[test]
  fn atomic_write_replaces_the_file_and_leaves_no_temporary_file() {
    let dir = tempfile::tempdir().unwrap();
    let target = dir.path().join("settings.json");
    write_atomic(&target, b"old").unwrap();
    write_atomic(&target, b"new").unwrap();
    assert_eq!(fs::read(&target).unwrap(), b"new");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    assert!(write_atomic(&dir.path().join("missing/x.json"), b"x").is_err());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
  }

  #[test]
  fn a_write_over_a_newer_version_is_refused() {
    let (_d, root) = doc_root();
    write_text_over(&root, "a.html", "1", "").unwrap();
    assert!(write_text_over(&root, "a.html", "2", "").is_err());
    assert!(write_text_over(&root, "a.html", "2", "0").is_err());
    assert_eq!(read_text(&root, "a.html").unwrap(), "1");
    write_text_over(&root, "a.html", "2", "1").unwrap();
    assert_eq!(read_text(&root, "a.html").unwrap(), "2");
    fs::remove_file(root.join("a.html")).unwrap();
    assert!(write_text_over(&root, "a.html", "3", "2").is_err());
  }

  #[test]
  fn rejects_paths_outside_the_doc_root() {
    let (_d, root) = doc_root();
    for bad in ["../x", "a/../../x", "/etc/passwd", "C:/x", "a/C:x"] {
      assert!(resolve(&root, bad).is_err(), "{bad}");
    }
    assert_eq!(resolve(&root, "a/./b\\c.html").unwrap(), root.join("a").join("b").join("c.html"));
  }

  #[cfg(unix)]
  #[test]
  fn rejects_symlink_escape() {
    let (_d, root) = doc_root();
    let outside = tempfile::tempdir().unwrap();
    std::os::unix::fs::symlink(outside.path(), root.join("link")).unwrap();
    assert!(resolve(&root, "link/secret.txt").is_err());
  }

  #[test]
  fn binary_files_are_created_once_and_only_images_are_served() {
    let (_d, root) = doc_root();
    write_new(&root, "n.assets/a.PNG", &[1, 2]).unwrap();
    assert!(write_new(&root, "n.assets/a.PNG", &[3]).is_err());
    assert_eq!(read_image(&root, "n.assets/a.PNG").unwrap(), (vec![1, 2], "image/png"));
    assert_eq!((image_mime("JPG"), image_mime("svg"), image_mime("html")), (Some("image/jpeg"), Some("image/svg+xml"), None));
    write_text(&root, "n.html", "x").unwrap();
    assert!(read_image(&root, "n.html").is_err());
    assert!(read_image(&root, "../x.png").is_err());
    assert!(write_new(&root, "../x.png", &[1]).is_err());
  }

  #[test]
  fn write_read_list_rename_remove() {
    let (_d, root) = doc_root();
    write_text(&root, "dir/Note.html", "<p>x</p>").unwrap();
    assert_eq!(read_text(&root, "dir/Note.html").unwrap(), "<p>x</p>");
    write_text(&root, "dir/Note.html", "<p>y</p>").unwrap();
    assert_eq!(read_text(&root, "dir/Note.html").unwrap(), "<p>y</p>");
    let paths: Vec<_> = list_all(&root).unwrap().into_iter().map(|e| (e.path, e.kind)).collect();
    assert_eq!(paths, vec![("dir".to_string(), "dir"), ("dir/Note.html".to_string(), "file")]);

    write_text(&root, "other.html", "o").unwrap();
    assert!(rename(&root, "dir/Note.html", "other.html").is_err());
    rename(&root, "dir/Note.html", "sub/Renamed.html").unwrap();
    assert!(root.join("sub/Renamed.html").exists());
    rename(&root, "other.html", "Other.html").unwrap();

    // Only the check: calling remove() would fill the developer's trash (the app self-test covers it).
    assert_eq!(removable(&root, "sub").unwrap(), root.join("sub"));
    assert!(removable(&root, "missing").is_err());
    assert!(removable(&root, "").is_err());
    assert!(write_text(&root, "", "x").is_err());
  }
}
