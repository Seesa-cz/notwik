// Where the app keeps its files (D62): config, data and cache folders named after the build (notwik, or notwik-dev
// for a debug build), overridable by NOTWIK_CONFIG_DIR and NOTWIK_DATA_DIR. A debug build takes over the settings
// and themes of the former dev.notwik.app config folder on its first start.
use std::{
  fs,
  path::{Path, PathBuf},
};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

/// Folder name of this build under the system folders.
pub const NAME: &str = if cfg!(debug_assertions) { "notwik-dev" } else { "notwik" };
/// Config folder of the builds before D62 (the Tauri identifier), migrated by a debug build.
const LEGACY_NAME: &str = "dev.notwik.app";

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct Paths {
  /// settings.json, themes/.
  pub config: PathBuf,
  /// logs/, the service token, services.pids.
  pub data: PathBuf,
  /// Note index cache.
  pub cache: PathBuf,
}

/// The system folders the app folders are made in.
struct Base {
  config: Option<PathBuf>,
  local_data: Option<PathBuf>,
  cache: Option<PathBuf>,
}

fn non_empty(value: Option<String>) -> Option<PathBuf> {
  value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// Windows has no separate cache folder: the cache goes inside the data folder (%LOCALAPPDATA%\notwik\cache).
fn resolve(name: &str, config_env: Option<String>, data_env: Option<String>, base: Base, cache_in_data: bool) -> Result<Paths, String> {
  let config = match non_empty(config_env) {
    Some(dir) => dir,
    None => base.config.ok_or("no config folder on this system (set NOTWIK_CONFIG_DIR)")?.join(name),
  };
  let data = match non_empty(data_env) {
    Some(dir) => dir,
    None => base.local_data.ok_or("no data folder on this system (set NOTWIK_DATA_DIR)")?.join(name),
  };
  let cache = if cache_in_data { data.join("cache") } else { base.cache.ok_or("no cache folder on this system")?.join(name) };
  Ok(Paths { config, data, cache })
}

/// The folders of this build; the environment is read on every call, so a test or a restart sees a change.
pub fn paths() -> Result<Paths, String> {
  let base = Base { config: dirs::config_dir(), local_data: dirs::data_local_dir(), cache: dirs::cache_dir() };
  resolve(NAME, std::env::var("NOTWIK_CONFIG_DIR").ok(), std::env::var("NOTWIK_DATA_DIR").ok(), base, cfg!(windows))
}

/// Text printed by `notwik --paths`.
pub fn describe(paths: &Paths) -> String {
  format!("config  {}\ndata    {}\ncache   {}\n", paths.config.display(), paths.data.display(), paths.cache.display())
}

/// Copies settings.json and the theme files from `legacy` into `config` when `config` has no settings yet.
/// Returns whether anything was taken over; the old folder is left untouched.
fn take_over(legacy: &Path, config: &Path) -> std::io::Result<bool> {
  let old_settings = legacy.join("settings.json");
  if config.join("settings.json").exists() || !old_settings.is_file() {
    return Ok(false);
  }
  fs::create_dir_all(config)?;
  let old_themes = legacy.join("themes");
  if old_themes.is_dir() {
    let themes = config.join("themes");
    fs::create_dir_all(&themes)?;
    for entry in fs::read_dir(&old_themes)? {
      let entry = entry?;
      if entry.file_type()?.is_file() {
        fs::copy(entry.path(), themes.join(entry.file_name()))?;
      }
    }
  }
  // Settings last: their presence marks a finished take-over.
  fs::copy(&old_settings, config.join("settings.json"))?;
  Ok(true)
}

/// Debug build only: takes over the settings of the former dev.notwik.app folder, unless the folder is overridden.
pub fn migrate_legacy() {
  if !cfg!(debug_assertions) || std::env::var_os("NOTWIK_CONFIG_DIR").is_some() {
    return;
  }
  let (Some(base), Ok(paths)) = (dirs::config_dir(), paths()) else { return };
  match take_over(&base.join(LEGACY_NAME), &paths.config) {
    Ok(true) => eprintln!("notwik: settings taken over from {}", base.join(LEGACY_NAME).display()),
    Ok(false) => {}
    Err(e) => eprintln!("notwik: settings not taken over from {}: {e}", base.join(LEGACY_NAME).display()),
  }
}

/// On Windows a release build has no console; `notwik --paths` from a console attaches to it to print.
#[cfg(windows)]
fn attach_console() {
  unsafe extern "system" {
    fn AttachConsole(process_id: u32) -> i32;
  }
  const ATTACH_PARENT_PROCESS: u32 = u32::MAX;
  // Fails harmlessly when there is no parent console or one is attached already.
  unsafe {
    AttachConsole(ATTACH_PARENT_PROCESS);
  }
}

/// Handles `--paths` before the window starts; true = the process should exit.
pub fn handle_cli() -> bool {
  if !std::env::args().skip(1).any(|arg| arg == "--paths") {
    return false;
  }
  #[cfg(windows)]
  attach_console();
  match paths() {
    Ok(paths) => print!("{}", describe(&paths)),
    Err(e) => eprintln!("notwik: {e}"),
  }
  true
}

/// The folders shown in the settings dialog.
#[tauri::command]
pub fn paths_info() -> Result<Paths, String> {
  paths()
}

/// Opens one of the folders (config, data, cache) in the file manager, creating it first.
#[tauri::command]
pub fn paths_open(app: AppHandle, kind: String) -> Result<(), String> {
  let paths = paths()?;
  let folder = match kind.as_str() {
    "config" => paths.config,
    "data" => paths.data,
    "cache" => paths.cache,
    other => return Err(format!("unknown folder: {other}")),
  };
  fs::create_dir_all(&folder).map_err(|e| format!("{}: {e}", folder.display()))?;
  app.opener().open_path(folder.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn base(root: &Path) -> Base {
    Base { config: Some(root.join("cfg")), local_data: Some(root.join("local")), cache: Some(root.join("cache")) }
  }

  #[test]
  fn folders_are_named_after_the_build() {
    let root = Path::new("/r");
    let paths = resolve("notwik", None, None, base(root), false).unwrap();
    assert_eq!(paths, Paths { config: root.join("cfg/notwik"), data: root.join("local/notwik"), cache: root.join("cache/notwik") });
  }

  #[test]
  fn windows_keeps_the_cache_inside_the_data_folder() {
    let root = Path::new("/r");
    let paths = resolve("notwik", None, None, base(root), true).unwrap();
    assert_eq!(paths.cache, root.join("local/notwik/cache"));
  }

  #[test]
  fn environment_overrides_config_and_data() {
    let root = Path::new("/r");
    let paths = resolve("notwik", Some("/x/conf".into()), Some(" /x/data ".into()), base(root), true).unwrap();
    assert_eq!(paths.config, PathBuf::from("/x/conf"));
    assert_eq!(paths.data, PathBuf::from("/x/data"));
    assert_eq!(paths.cache, PathBuf::from("/x/data/cache"));
    // An empty variable counts as not set.
    let paths = resolve("notwik", Some("  ".into()), None, base(root), false).unwrap();
    assert_eq!(paths.config, root.join("cfg/notwik"));
  }

  #[test]
  fn missing_system_folder_is_an_error_unless_overridden() {
    let none = Base { config: None, local_data: None, cache: None };
    assert!(resolve("notwik", None, Some("/d".into()), none, true).is_err());
    let none = Base { config: None, local_data: None, cache: None };
    assert!(resolve("notwik", Some("/c".into()), Some("/d".into()), none, true).is_ok());
  }

  #[test]
  fn legacy_settings_and_themes_are_taken_over_once() {
    let dir = tempfile::tempdir().unwrap();
    let legacy = dir.path().join("dev.notwik.app");
    let config = dir.path().join("notwik-dev");
    fs::create_dir_all(legacy.join("themes")).unwrap();
    fs::write(legacy.join("settings.json"), "{\"author\":\"A\"}").unwrap();
    fs::write(legacy.join("themes/Mine.txt"), "bg = #000000").unwrap();
    assert!(take_over(&legacy, &config).unwrap());
    assert_eq!(fs::read_to_string(config.join("settings.json")).unwrap(), "{\"author\":\"A\"}");
    assert_eq!(fs::read_to_string(config.join("themes/Mine.txt")).unwrap(), "bg = #000000");
    // Later changes in the new folder are never overwritten.
    fs::write(config.join("settings.json"), "{\"author\":\"B\"}").unwrap();
    assert!(!take_over(&legacy, &config).unwrap());
    assert_eq!(fs::read_to_string(config.join("settings.json")).unwrap(), "{\"author\":\"B\"}");
    assert!(legacy.join("settings.json").exists());
  }

  #[test]
  fn nothing_to_take_over_without_legacy_settings() {
    let dir = tempfile::tempdir().unwrap();
    assert!(!take_over(&dir.path().join("missing"), &dir.path().join("new")).unwrap());
    assert!(!dir.path().join("new").exists());
  }
}
