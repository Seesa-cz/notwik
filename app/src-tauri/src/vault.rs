// Local vault storage: path containment, atomic writes, recursive listing and change watching.
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher, event::ModifyKind};
use serde::Serialize;
use std::{
  fs, io,
  path::{Component, Path, PathBuf},
  sync::Mutex,
  time::UNIX_EPOCH,
};
use tauri::{AppHandle, Emitter, State};

const TMP_SUFFIX: &str = ".notwik-tmp";

#[derive(Default)]
pub struct VaultState {
  root: Mutex<Option<PathBuf>>,
  watcher: Mutex<Option<RecommendedWatcher>>,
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

/// Joins a vault-relative path onto the root; only plain name components are accepted.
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
  // Symlinks must not lead outside the vault: check the nearest existing ancestor.
  let mut probe = out.as_path();
  while !probe.exists() {
    probe = probe.parent().ok_or_else(|| format!("path outside vault: {rel}"))?;
  }
  let canon = probe.canonicalize().map_err(err)?;
  if !canon.starts_with(root) {
    return Err(format!("path outside vault: {rel}"));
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

pub fn write_text(root: &Path, rel: &str, content: &str) -> Result<(), String> {
  let target = resolve(root, rel)?;
  if target == root {
    return Err("cannot write the vault root".into());
  }
  if let Some(parent) = target.parent() {
    fs::create_dir_all(parent).map_err(err)?;
  }
  let mut tmp = target.clone().into_os_string();
  tmp.push(TMP_SUFFIX);
  fs::write(&tmp, content).map_err(|e| format!("{rel}: {e}"))?;
  fs::rename(&tmp, &target).map_err(|e| {
    let _ = fs::remove_file(&tmp);
    format!("{rel}: {e}")
  })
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

/// Resolves an existing entry that may be deleted (anything inside the vault, never the root).
pub fn removable(root: &Path, rel: &str) -> Result<PathBuf, String> {
  let target = resolve(root, rel)?;
  if target == root {
    return Err("cannot remove the vault root".into());
  }
  fs::symlink_metadata(&target).map_err(|e| format!("{rel}: {e}"))?;
  Ok(target)
}

/// Moves a file or folder to the OS trash (D15).
pub fn remove(root: &Path, rel: &str) -> Result<(), String> {
  trash::delete(removable(root, rel)?).map_err(|e| format!("{rel}: {e}"))
}

fn current_root(state: &State<VaultState>) -> Result<PathBuf, String> {
  state.root.lock().map_err(err)?.clone().ok_or_else(|| "no vault open".to_string())
}

#[tauri::command]
pub fn vault_open(state: State<VaultState>, root: String, create: bool) -> Result<String, String> {
  let canon = open_root(&root, create)?;
  *state.watcher.lock().map_err(err)? = None;
  *state.root.lock().map_err(err)? = Some(canon.clone());
  Ok(canon.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn vault_list(state: State<VaultState>) -> Result<Vec<Entry>, String> {
  list_all(&current_root(&state)?)
}

#[tauri::command]
pub fn vault_read(state: State<VaultState>, path: String) -> Result<String, String> {
  read_text(&current_root(&state)?, &path)
}

#[tauri::command]
pub fn vault_write(state: State<VaultState>, path: String, content: String) -> Result<(), String> {
  write_text(&current_root(&state)?, &path, &content)
}

#[tauri::command]
pub fn vault_mkdir(state: State<VaultState>, path: String) -> Result<(), String> {
  mkdir(&current_root(&state)?, &path)
}

#[tauri::command]
pub fn vault_rename(state: State<VaultState>, from: String, to: String) -> Result<(), String> {
  rename(&current_root(&state)?, &from, &to)
}

#[tauri::command]
pub fn vault_remove(state: State<VaultState>, path: String) -> Result<(), String> {
  remove(&current_root(&state)?, &path)
}

/// Starts watching the open vault; changes are emitted as "vault-change" events.
#[tauri::command]
pub fn vault_watch(app: AppHandle, state: State<VaultState>) -> Result<(), String> {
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
      let _ = app.emit("vault-change", Change { kind, paths });
    }
  })
  .map_err(err)?;
  watcher.watch(&root, RecursiveMode::Recursive).map_err(err)?;
  *state.watcher.lock().map_err(err)? = Some(watcher);
  Ok(())
}

#[tauri::command]
pub fn vault_unwatch(state: State<VaultState>) -> Result<(), String> {
  *state.watcher.lock().map_err(err)? = None;
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn vault() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = open_root(dir.path().to_str().unwrap(), false).unwrap();
    (dir, root)
  }

  #[test]
  fn rejects_paths_outside_the_vault() {
    let (_d, root) = vault();
    for bad in ["../x", "a/../../x", "/etc/passwd", "C:/x", "a/C:x"] {
      assert!(resolve(&root, bad).is_err(), "{bad}");
    }
    assert_eq!(resolve(&root, "a/./b\\c.html").unwrap(), root.join("a").join("b").join("c.html"));
  }

  #[cfg(unix)]
  #[test]
  fn rejects_symlink_escape() {
    let (_d, root) = vault();
    let outside = tempfile::tempdir().unwrap();
    std::os::unix::fs::symlink(outside.path(), root.join("link")).unwrap();
    assert!(resolve(&root, "link/secret.txt").is_err());
  }

  #[test]
  fn write_read_list_rename_remove() {
    let (_d, root) = vault();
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
