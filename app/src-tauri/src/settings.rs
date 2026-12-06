// App settings kept in the OS app config folder: last opened DocRoot, default note author, open tabs, autosave, navigation panel, tag order and theme.
use std::{collections::BTreeMap, fs, path::PathBuf};
use tauri::{AppHandle, Manager};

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

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct Semantic {
  enabled: bool,
  url: String,
  token: String,
}

impl Default for Semantic {
  fn default() -> Self {
    Semantic { enabled: false, url: "http://127.0.0.1:7731".into(), token: String::new() }
  }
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

fn file(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("settings.json"))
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
pub fn settings_set_semantic(app: AppHandle, enabled: bool, url: String, token: String) -> Result<(), String> {
  update(&app, |s| s.semantic = Semantic { enabled, url: url.trim().to_string(), token: token.trim().to_string() })
}

#[tauri::command]
pub fn settings_language(app: AppHandle) -> Result<&'static str, String> {
  Ok(language(load(&app)?.language.as_deref()))
}

#[tauri::command]
pub fn settings_set_language(app: AppHandle, language: String) -> Result<(), String> {
  update(&app, |s| s.language = Some(self::language(Some(&language)).into()))
}
