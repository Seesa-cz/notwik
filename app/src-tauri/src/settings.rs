// App settings kept in the OS app config folder: last opened DocRoot, default note author, open tabs, autosave, navigation panel, tag order and theme.
use std::{collections::BTreeMap, fs, path::PathBuf};
use tauri::AppHandle;

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct Settings {
  // The alias reads settings written before the rename.
  #[serde(alias = "vault")]
  doc_root: Option<String>,
  author: Option<String>,
  /// Open notes per DocRoot. A missing field must not discard the rest of the file.
  #[serde(default)]
  tabs: BTreeMap<String, Tabs>,
  #[serde(default)]
  autosave: Autosave,
  #[serde(default)]
  navigation: Navigation,
  /// Order of the tags in the filter dialog: "name" or "count".
  tag_sort: Option<String>,
  /// Name of the chosen theme file in `themes/`; none means the built-in Light.
  theme: Option<String>,
  /// UI language: "cs" or "en"; applied after a restart.
  language: Option<String>,
  /// Optional semantic search service (notwik-semantic).
  #[serde(default)]
  semantic: Semantic,
  /// Optional MCP server.
  #[serde(default)]
  mcp: Mcp,
  /// Folders left out of the semantic search, per DocRoot (T141); DocRoot-relative, '/'-separated.
  #[serde(default)]
  semantic_exclude: BTreeMap<String, Vec<String>>,
}

fn language(stored: Option<&str>) -> &'static str {
  if stored == Some("en") { "en" } else { "cs" }
}

fn tag_sort(stored: Option<&str>) -> &'static str {
  if stored == Some("count") { "count" } else { "name" }
}

/// Left panel; the width is kept while it is collapsed.
#[derive(serde::Serialize, serde::Deserialize, Clone, Copy)]
pub struct Navigation {
  width: u32,
  collapsed: bool,
}

impl Default for Navigation {
  fn default() -> Self {
    Navigation { width: 280, collapsed: false }
  }
}

impl Navigation {
  fn new(width: u32, collapsed: bool) -> Self {
    Navigation { width: width.clamp(200, 600), collapsed }
  }
}

/// The app starts and stops the sidecar itself (D51); older files also hold a url and a token, which are ignored.
#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Semantic {
  enabled: bool,
  /// Absolute path of notwik-semantic; empty = the one in the repository checkout (T130).
  executable: String,
}

/// The MCP server the app runs: off by default; reads the whole DocRoot, writes only below `write_dir` ('.' = everywhere).
#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct Mcp {
  pub enabled: bool,
  pub port: u16,
  pub write_dir: String,
  /// Usage log of the tool calls (D52); on by default.
  pub usage_log: bool,
  /// Absolute path of the usage log file; empty = `mcp-usage.jsonl` in the logs folder of the app.
  pub usage_log_path: String,
}

impl Default for Mcp {
  fn default() -> Self {
    Mcp { enabled: false, port: crate::services::DEFAULT_MCP_PORT, write_dir: ".".into(), usage_log: true, usage_log_path: String::new() }
  }
}

/// A path as typed: empty or absolute (a service runs elsewhere than the app, so a relative path would be ambiguous).
fn clean_absolute_path(input: &str, what: &str) -> Result<String, String> {
  let text = input.trim();
  if !text.is_empty() && !std::path::Path::new(text).is_absolute() {
    return Err(format!("{input}: {what} must be an absolute path"));
  }
  Ok(text.to_string())
}

/// A folder inside the DocRoot as the MCP server takes it: '.' or a relative path without '..'.
fn clean_write_dir(input: &str) -> Result<String, String> {
  let text = input.trim().replace('\\', "/");
  let text = text.trim_matches('/');
  if text.is_empty() || text == "." {
    return Ok(".".into());
  }
  if text.contains(':') || text.split('/').any(|part| part == ".." || part.is_empty()) {
    return Err(format!("{input}: not a folder inside the DocRoot"));
  }
  Ok(text.split('/').filter(|part| *part != ".").collect::<Vec<_>>().join("/"))
}

/// Folders to leave out of the semantic search: each a folder inside the DocRoot (not the DocRoot itself), sorted, without repeats.
fn clean_exclude(folders: &[String]) -> Result<Vec<String>, String> {
  let mut out = Vec::new();
  for folder in folders {
    let clean = clean_write_dir(folder)?;
    if clean == "." {
      return Err(format!("{folder}: choose a folder inside the DocRoot"));
    }
    if !out.iter().any(|f: &String| f.eq_ignore_ascii_case(&clean)) {
      out.push(clean);
    }
  }
  out.sort();
  Ok(out)
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Copy)]
pub struct Autosave {
  enabled: bool,
  /// Quiet time after the last change before a note is saved.
  seconds: u32,
}

impl Default for Autosave {
  fn default() -> Self {
    Autosave { enabled: true, seconds: 2 }
  }
}

impl Autosave {
  fn new(enabled: bool, seconds: u32) -> Self {
    Autosave { enabled, seconds: seconds.clamp(1, 600) }
  }
}

#[derive(serde::Serialize, serde::Deserialize, Default, Clone)]
pub struct Tabs {
  tabs: Vec<String>,
  active: Option<String>,
  /// Note shown on the right of the active one.
  side: Option<String>,
}

fn file(_app: &AppHandle) -> Result<PathBuf, String> {
  Ok(crate::paths::paths()?.config.join("settings.json"))
}

fn load(app: &AppHandle) -> Result<Settings, String> {
  // A missing or damaged file just means nothing is remembered.
  let text = fs::read_to_string(file(app)?).unwrap_or_default();
  Ok(serde_json::from_str(&text).unwrap_or_default())
}

/// Changes one setting and keeps the others.
fn update(app: &AppHandle, change: impl FnOnce(&mut Settings)) -> Result<(), String> {
  let mut settings = load(app)?;
  change(&mut settings);
  let target = file(app)?;
  if let Some(dir) = target.parent() {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  }
  let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
  crate::doc_root::write_atomic(&target, text.as_bytes()).map_err(|e| format!("{}: {e}", target.display()))
}

#[tauri::command]
pub fn settings_doc_root(app: AppHandle) -> Result<Option<String>, String> {
  Ok(load(&app)?.doc_root)
}

#[tauri::command]
pub fn settings_set_doc_root(app: AppHandle, path: String) -> Result<(), String> {
  update(&app, |s| s.doc_root = Some(path))?;
  // The MCP server runs over the open DocRoot.
  crate::services::apply(&app);
  Ok(())
}

#[tauri::command]
pub fn settings_author(app: AppHandle) -> Result<Option<String>, String> {
  Ok(load(&app)?.author)
}

#[tauri::command]
pub fn settings_set_author(app: AppHandle, author: String) -> Result<(), String> {
  update(&app, |s| s.author = Some(author))
}

#[tauri::command]
pub fn settings_tabs(app: AppHandle, doc_root: String) -> Result<Tabs, String> {
  Ok(load(&app)?.tabs.remove(&doc_root).unwrap_or_default())
}

#[tauri::command]
pub fn settings_set_tabs(
  app: AppHandle,
  doc_root: String,
  tabs: Vec<String>,
  active: Option<String>,
  side: Option<String>,
) -> Result<(), String> {
  update(&app, |s| {
    s.tabs.insert(doc_root, Tabs { tabs, active, side });
  })
}

#[tauri::command]
pub fn settings_autosave(app: AppHandle) -> Result<Autosave, String> {
  // The file may have been edited by hand.
  let stored = load(&app)?.autosave;
  Ok(Autosave::new(stored.enabled, stored.seconds))
}

#[tauri::command]
pub fn settings_set_autosave(app: AppHandle, enabled: bool, seconds: u32) -> Result<(), String> {
  update(&app, |s| s.autosave = Autosave::new(enabled, seconds))
}

#[tauri::command]
pub fn settings_navigation(app: AppHandle) -> Result<Navigation, String> {
  let stored = load(&app)?.navigation;
  Ok(Navigation::new(stored.width, stored.collapsed))
}

#[tauri::command]
pub fn settings_set_navigation(app: AppHandle, width: u32, collapsed: bool) -> Result<(), String> {
  update(&app, |s| s.navigation = Navigation::new(width, collapsed))
}

#[tauri::command]
pub fn settings_tag_sort(app: AppHandle) -> Result<&'static str, String> {
  Ok(tag_sort(load(&app)?.tag_sort.as_deref()))
}

#[tauri::command]
pub fn settings_set_tag_sort(app: AppHandle, sort: String) -> Result<(), String> {
  update(&app, |s| s.tag_sort = Some(tag_sort(Some(&sort)).into()))
}

#[tauri::command]
pub fn settings_theme(app: AppHandle) -> Result<Option<String>, String> {
  Ok(load(&app)?.theme)
}

#[tauri::command]
pub fn settings_set_theme(app: AppHandle, name: String) -> Result<(), String> {
  update(&app, |s| s.theme = Some(name))
}

#[cfg(test)]
mod tests {
  #[test]
  fn autosave_is_on_by_default_and_stays_in_range() {
    let s: super::Settings = serde_json::from_str("{}").unwrap();
    assert_eq!((s.autosave.enabled, s.autosave.seconds), (true, 2));
    assert_eq!(super::Autosave::new(false, 0).seconds, 1);
    assert_eq!(super::Autosave::new(true, 9999).seconds, 600);
  }

  #[test]
  fn navigation_is_open_by_default_and_its_width_stays_in_range() {
    let s: super::Settings = serde_json::from_str("{}").unwrap();
    assert_eq!((s.navigation.width, s.navigation.collapsed), (280, false));
    assert_eq!(super::Navigation::new(0, true).width, 200);
    assert_eq!(super::Navigation::new(9999, false).width, 600);
  }

  #[test]
  fn tags_are_sorted_by_name_unless_count_is_chosen() {
    assert_eq!(super::tag_sort(None), "name");
    assert_eq!(super::tag_sort(Some("x")), "name");
    assert_eq!(super::tag_sort(Some("count")), "count");
  }

  #[test]
  fn the_write_folder_is_a_relative_path_inside_the_docroot() {
    for (input, clean) in [("", "."), (".", "."), (" ./ ", "."), ("Projects", "Projects"), ("/a\\b/", "a/b"), ("./x/./y", "x/y")] {
      assert_eq!(super::clean_write_dir(input).as_deref(), Ok(clean), "{input}");
    }
    for bad in ["..", "a/../b", "../x", "C:/x", "a//b"] {
      assert!(super::clean_write_dir(bad).is_err(), "{bad}");
    }
  }

  #[test]
  fn the_usage_log_path_is_empty_or_absolute() {
    // An absolute path differs per platform: `/var/log` has no drive letter on Windows.
    let abs = if cfg!(windows) { "C:\\logs\\u.jsonl" } else { "/var/log/u.jsonl" };
    for (input, clean) in [("", ""), ("  ", ""), (&format!(" {abs} ") as &str, abs)] {
      assert_eq!(super::clean_absolute_path(input, "the usage log").as_deref(), Ok(clean), "{input}");
    }
    assert!(super::clean_absolute_path("logs/u.jsonl", "the usage log").is_err());
  }

  #[test]
  fn the_usage_log_is_on_by_default_and_older_files_keep_that() {
    let s: super::Settings = serde_json::from_str(r#"{"mcp":{"enabled":true,"port":7800}}"#).unwrap();
    assert!(s.mcp.usage_log);
    assert_eq!(s.mcp.usage_log_path, "");
    let s: super::Settings = serde_json::from_str(r#"{"mcp":{"usageLog":false,"usageLogPath":"/x/u.jsonl"}}"#).unwrap();
    assert_eq!((s.mcp.usage_log, s.mcp.usage_log_path.as_str()), (false, "/x/u.jsonl"));
  }

  #[test]
  fn semantic_and_mcp_settings_read_older_files() {
    let s: super::Settings = serde_json::from_str(r#"{"semantic":{"enabled":true,"url":"http://x","token":"t"}}"#).unwrap();
    assert!(s.semantic.enabled);
    assert_eq!((s.mcp.enabled, s.mcp.port, s.mcp.write_dir.as_str()), (false, 7732, "."));
    let s: super::Settings = serde_json::from_str(r#"{"mcp":{"enabled":true,"writeDir":"Notes"}}"#).unwrap();
    assert_eq!((s.mcp.enabled, s.mcp.port, s.mcp.write_dir.as_str()), (true, 7732, "Notes"));
  }

  #[test]
  fn excluded_folders_are_inside_the_docroot_and_kept_once() {
    assert_eq!(super::clean_exclude(&["b\\x/".into(), "a".into(), "B/x".into()]).unwrap(), vec!["a".to_string(), "b/x".to_string()]);
    assert!(super::clean_exclude(&[".".into()]).is_err());
    assert!(super::clean_exclude(&["../a".into()]).is_err());
    let s: super::Settings = serde_json::from_str(r#"{"semantic_exclude":{"/x":["logs"]}}"#).unwrap();
    assert_eq!(s.semantic_exclude["/x"], vec!["logs".to_string()]);
    let s: super::Settings = serde_json::from_str("{}").unwrap();
    assert!(s.semantic_exclude.is_empty());
  }

  #[test]
  fn older_settings_files_are_still_read() {
    let s: super::Settings = serde_json::from_str(r#"{"vault":"/x","author":"a"}"#).unwrap();
    assert_eq!((s.doc_root.as_deref(), s.author.as_deref(), s.tabs.len()), (Some("/x"), Some("a"), 0));
    let s: super::Settings = serde_json::from_str(r#"{"tabs":{"/x":{"tabs":["a.html"],"active":null}}}"#).unwrap();
    assert_eq!((s.tabs["/x"].tabs.len(), s.tabs["/x"].side.as_deref()), (1, None));
  }
}

#[tauri::command]
pub fn settings_semantic(app: AppHandle) -> Result<Semantic, String> {
  Ok(load(&app)?.semantic)
}

#[tauri::command]
pub fn settings_set_semantic(app: AppHandle, enabled: bool, executable: String) -> Result<(), String> {
  let executable = clean_absolute_path(&executable, "the semantic search program")?;
  update(&app, |s| s.semantic = Semantic { enabled, executable })?;
  crate::services::apply(&app);
  Ok(())
}

#[tauri::command]
pub fn settings_mcp(app: AppHandle) -> Result<Mcp, String> {
  Ok(load(&app)?.mcp)
}

#[tauri::command]
pub fn settings_set_mcp(app: AppHandle, enabled: bool, port: u16, write_dir: String, usage_log: bool, usage_log_path: String) -> Result<(), String> {
  if port < 1024 || port == crate::services::SEMANTIC_PORT {
    return Err(format!("{port}: choose a port from 1024 up, other than {}", crate::services::SEMANTIC_PORT));
  }
  let write_dir = clean_write_dir(&write_dir)?;
  let usage_log_path = clean_absolute_path(&usage_log_path, "the usage log")?;
  update(&app, |s| s.mcp = Mcp { enabled, port, write_dir, usage_log, usage_log_path })?;
  crate::services::apply(&app);
  Ok(())
}

#[tauri::command]
pub fn settings_semantic_exclude(app: AppHandle, doc_root: String) -> Result<Vec<String>, String> {
  Ok(load(&app)?.semantic_exclude.remove(&doc_root).unwrap_or_default())
}

/// Saves the folders left out of the semantic search for a DocRoot; the MCP server is restarted with the new list.
#[tauri::command]
pub fn settings_set_semantic_exclude(app: AppHandle, doc_root: String, folders: Vec<String>) -> Result<Vec<String>, String> {
  let folders = clean_exclude(&folders)?;
  let stored = folders.clone();
  update(&app, |s| {
    if stored.is_empty() {
      s.semantic_exclude.remove(&doc_root);
    } else {
      s.semantic_exclude.insert(doc_root, stored);
    }
  })?;
  crate::services::apply(&app);
  Ok(folders)
}

/// What the services should be, for the services module.
pub struct ServicesWanted {
  pub semantic: bool,
  pub semantic_executable: String,
  pub mcp: Mcp,
  pub doc_root: Option<String>,
  /// Folders of `doc_root` left out of the semantic search.
  pub semantic_exclude: Vec<String>,
}

pub fn services_wanted(app: &AppHandle) -> Result<ServicesWanted, String> {
  let mut s = load(app)?;
  let semantic_exclude = s.doc_root.as_ref().and_then(|r| s.semantic_exclude.remove(r)).unwrap_or_default();
  Ok(ServicesWanted { semantic: s.semantic.enabled, semantic_executable: s.semantic.executable, mcp: s.mcp, doc_root: s.doc_root, semantic_exclude })
}

/// Saves where the install script put notwik-semantic (T130); the switch stays as it is.
pub fn set_semantic_executable(app: &AppHandle, executable: &str) -> Result<(), String> {
  update(app, |s| s.semantic.executable = executable.to_string())
}

#[tauri::command]
pub fn settings_language(app: AppHandle) -> Result<&'static str, String> {
  Ok(language(load(&app)?.language.as_deref()))
}

#[tauri::command]
pub fn settings_set_language(app: AppHandle, language: String) -> Result<(), String> {
  update(&app, |s| s.language = Some(self::language(Some(&language)).into()))
}
