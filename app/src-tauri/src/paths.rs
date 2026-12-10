// Where the app keeps its files (D62, D63). The first rule that applies wins, nothing is merged:
//   1. `--config <dir>`  2. NOTWIK_CONFIG_DIR  3. `notwik-data/` next to the executable, only when it exists
//   4. the OS folders, named after the build (notwik, or notwik-dev for a debug build).
// Rules 1–3 name one root folder with config/, data/ and cache/ inside. A debug build on the OS folders takes over
// the settings and themes of the former dev.notwik.app config folder on its first start.
use std::{
  ffi::OsString,
  fs,
  path::{Path, PathBuf},
  sync::OnceLock,
};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

/// Folder name of this build under the OS folders.
pub const NAME: &str = if cfg!(debug_assertions) { "notwik-dev" } else { "notwik" };
/// Config folder of the builds before D62 (the Tauri identifier), migrated by a debug build.
const LEGACY_NAME: &str = "dev.notwik.app";
/// Folder next to the executable that turns on the portable mode.
const PORTABLE_DIR: &str = "notwik-data";
const ENV: &str = "NOTWIK_CONFIG_DIR";

/// Which rule chose the folders.
#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Source {
  Argument,
  Environment,
  Portable,
  System,
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct Paths {
  pub source: Source,
  /// settings.json, themes/.
  pub config: PathBuf,
  /// logs/, the service token, services.pids, the webview data.
  pub data: PathBuf,
  /// Note index cache.
  pub cache: PathBuf,
}

/// What the folders are chosen from; gathered once, so the rules can be tested without the real process.
struct Inputs {
  argument: Option<PathBuf>,
  env: Option<OsString>,
  /// `notwik-data/` next to the executable, when it is a folder.
  portable: Option<PathBuf>,
  os_config: Option<PathBuf>,
  os_local_data: Option<PathBuf>,
  os_cache: Option<PathBuf>,
  /// Windows has no separate cache folder: the cache goes inside the data folder (%LOCALAPPDATA%\notwik\cache).
  cache_in_data: bool,
}

fn under(root: PathBuf, source: Source) -> Paths {
  Paths { source, config: root.join("config"), data: root.join("data"), cache: root.join("cache") }
}

fn resolve(name: &str, inputs: Inputs) -> Result<Paths, String> {
  if let Some(root) = inputs.argument {
    return Ok(under(root, Source::Argument));
  }
  if let Some(root) = inputs.env.filter(|v| !v.is_empty()) {
    return Ok(under(PathBuf::from(root), Source::Environment));
  }
  if let Some(root) = inputs.portable {
    return Ok(under(root, Source::Portable));
  }
  let config = inputs.os_config.ok_or(format!("no config folder on this system (use --config or {ENV})"))?.join(name);
  let data = inputs.os_local_data.ok_or(format!("no data folder on this system (use --config or {ENV})"))?.join(name);
  let cache = if inputs.cache_in_data { data.join("cache") } else { inputs.os_cache.ok_or("no cache folder on this system")?.join(name) };
  Ok(Paths { source: Source::System, config, data, cache })
}

/// The value of `--config <dir>` or `--config=<dir>`; Err when the option has no value.
fn config_argument(args: &[OsString]) -> Result<Option<PathBuf>, String> {
  let mut iter = args.iter();
  while let Some(arg) = iter.next() {
    let text = arg.to_string_lossy();
    if text == "--config" {
      return match iter.next() {
        Some(value) if !value.is_empty() => Ok(Some(PathBuf::from(value))),
        _ => Err("--config needs a folder".into()),
      };
    }
    if let Some(value) = text.strip_prefix("--config=") {
      return if value.is_empty() { Err("--config needs a folder".into()) } else { Ok(Some(PathBuf::from(value))) };
    }
  }
  Ok(None)
}

/// A relative path from the command line or the environment is taken from the folder the app was started in.
fn absolute(path: PathBuf) -> PathBuf {
  if path.is_absolute() { path } else { std::env::current_dir().map(|cwd| cwd.join(&path)).unwrap_or(path) }
}

fn compute() -> Result<Paths, String> {
  let args: Vec<OsString> = std::env::args_os().skip(1).collect();
  let portable = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|dir| dir.join(PORTABLE_DIR))).filter(|dir| dir.is_dir());
  let inputs = Inputs {
    argument: config_argument(&args)?.map(absolute),
    env: std::env::var_os(ENV).map(|v| absolute(PathBuf::from(v)).into_os_string()),
    portable,
    os_config: dirs::config_dir(),
    os_local_data: dirs::data_local_dir(),
    os_cache: dirs::cache_dir(),
    cache_in_data: cfg!(windows),
  };
  resolve(NAME, inputs)
}

/// The folders of this process; chosen once, as the command line, the environment and the executable do not change.
pub fn paths() -> Result<Paths, String> {
  static PATHS: OnceLock<Result<Paths, String>> = OnceLock::new();
  PATHS.get_or_init(compute).clone()
}

/// Folder of the webview's own data (WebView2 / WebKitGTK profile), so that it follows the chosen location.
pub fn webview_dir() -> Result<PathBuf, String> {
  Ok(paths()?.data.join("webview"))
}

/// Text printed by `notwik --paths`.
pub fn describe(paths: &Paths) -> String {
  let source = match paths.source {
    Source::Argument => "--config",
    Source::Environment => ENV,
    Source::Portable => "notwik-data next to the executable",
    Source::System => "system folders",
  };
  format!(
    "source  {source}\nconfig  {}\ndata    {}\ncache   {}\n",
    paths.config.display(),
    paths.data.display(),
    paths.cache.display()
  )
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

/// Debug build on the OS folders only: takes over the settings of the former dev.notwik.app folder.
pub fn migrate_legacy() {
  let Ok(paths) = paths() else { return };
  if !cfg!(debug_assertions) || paths.source != Source::System {
    return;
  }
  let Some(base) = dirs::config_dir() else { return };
  let legacy = base.join(LEGACY_NAME);
  match take_over(&legacy, &paths.config) {
    Ok(true) => eprintln!("notwik: settings taken over from {}", legacy.display()),
    Ok(false) => {}
    Err(e) => eprintln!("notwik: settings not taken over from {}: {e}", legacy.display()),
  }
}

/// On Windows a release build has no console; output for a console it was started from needs attaching to it.
/// A redirected output (`notwik --paths > file`, a pipe) already has a handle and must stay where it goes.
#[cfg(windows)]
fn attach_console() {
  unsafe extern "system" {
    fn AttachConsole(process_id: u32) -> i32;
    fn GetStdHandle(std_handle: u32) -> isize;
  }
  const ATTACH_PARENT_PROCESS: u32 = u32::MAX;
  const STD_OUTPUT_HANDLE: u32 = -11i32 as u32;
  unsafe {
    let handle = GetStdHandle(STD_OUTPUT_HANDLE);
    if handle == 0 || handle == -1 {
      // Fails harmlessly when there is no parent console.
      AttachConsole(ATTACH_PARENT_PROCESS);
    }
  }
}

/// Handles `--paths` and a wrong `--config` before the window starts; Some(exit code) = the process should end.
pub fn handle_cli() -> Option<i32> {
  let wants_paths = std::env::args().skip(1).any(|arg| arg == "--paths");
  let resolved = paths();
  if !wants_paths && resolved.is_ok() {
    return None;
  }
  #[cfg(windows)]
  attach_console();
  match resolved {
    Ok(paths) => {
      print!("{}", describe(&paths));
      Some(0)
    }
    Err(e) => {
      eprintln!("notwik: {e}");
      Some(2)
    }
  }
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

  fn inputs(root: &Path) -> Inputs {
    Inputs {
      argument: None,
      env: None,
      portable: None,
      os_config: Some(root.join("cfg")),
      os_local_data: Some(root.join("local")),
      os_cache: Some(root.join("cache")),
      cache_in_data: false,
    }
  }

  fn os(values: &[&str]) -> Vec<OsString> {
    values.iter().map(OsString::from).collect()
  }

  #[test]
  fn system_folders_are_named_after_the_build() {
    let root = Path::new("/r");
    let paths = resolve("notwik", inputs(root)).unwrap();
    assert_eq!(paths, Paths { source: Source::System, config: root.join("cfg/notwik"), data: root.join("local/notwik"), cache: root.join("cache/notwik") });
  }

  #[test]
  fn windows_keeps_the_cache_inside_the_data_folder() {
    let root = Path::new("/r");
    let paths = resolve("notwik", Inputs { cache_in_data: true, ..inputs(root) }).unwrap();
    assert_eq!(paths.cache, root.join("local/notwik/cache"));
  }

  #[test]
  fn first_rule_that_applies_wins() {
    let root = Path::new("/r");
    let all = || Inputs { argument: Some("/arg".into()), env: Some("/env".into()), portable: Some("/exe/notwik-data".into()), ..inputs(root) };
    let paths = resolve("notwik", all()).unwrap();
    assert_eq!(paths, Paths { source: Source::Argument, config: "/arg/config".into(), data: "/arg/data".into(), cache: "/arg/cache".into() });
    let paths = resolve("notwik", Inputs { argument: None, ..all() }).unwrap();
    assert_eq!((paths.source, paths.config), (Source::Environment, PathBuf::from("/env/config")));
    let paths = resolve("notwik", Inputs { argument: None, env: None, ..all() }).unwrap();
    assert_eq!((paths.source, paths.cache), (Source::Portable, PathBuf::from("/exe/notwik-data/cache")));
    // An empty variable counts as not set.
    let paths = resolve("notwik", Inputs { env: Some("".into()), ..inputs(root) }).unwrap();
    assert_eq!(paths.source, Source::System);
  }

  #[test]
  fn missing_system_folder_is_an_error_unless_a_folder_is_given() {
    let none = || Inputs { argument: None, env: None, portable: None, os_config: None, os_local_data: None, os_cache: None, cache_in_data: true };
    assert!(resolve("notwik", none()).is_err());
    assert!(resolve("notwik", Inputs { env: Some("/c".into()), ..none() }).is_ok());
  }

  #[test]
  fn config_option_in_both_spellings() {
    assert_eq!(config_argument(&os(&["--config", "/a"])).unwrap(), Some(PathBuf::from("/a")));
    assert_eq!(config_argument(&os(&["x", "--config=/b"])).unwrap(), Some(PathBuf::from("/b")));
    assert_eq!(config_argument(&os(&["--paths"])).unwrap(), None);
    assert!(config_argument(&os(&["--config"])).is_err());
    assert!(config_argument(&os(&["--config="])).is_err());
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
