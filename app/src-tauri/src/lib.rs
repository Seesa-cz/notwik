// Tauri setup and self-test commands (load the note given on the command line, read/write files, finish).
mod dropped;
mod paths;
mod semantic_install;
mod index_cache;
mod services;
mod settings;
mod themes;
mod doc_root;

use std::{env, fs};
use tauri::Manager;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadedNote {
  path: String,
  content: String,
  selftest_out: String,
}

#[tauri::command]
fn load_note() -> Result<Option<LoadedNote>, String> {
  // None = normal start; the note argument is only used by the self-test.
  let Ok(selftest_out) = env::var("NOTWIK_SELFTEST") else { return Ok(None) };
  let path = env::args().nth(1).ok_or("usage: NOTWIK_SELFTEST=<out.html> notwik <note.html>")?;
  let content = fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))?;
  Ok(Some(LoadedNote { path, content, selftest_out }))
}

/// The self-test file commands work outside the DocRoot, so they accept only the output file named by
/// NOTWIK_SELFTEST; in a normal run they refuse everything.
fn selftest_path(selftest_out: Option<&str>, path: &str) -> Result<(), String> {
  match selftest_out {
    Some(out) if !out.is_empty() && out == path => Ok(()),
    Some(_) => Err(format!("not the self-test output file: {path}")),
    None => Err("available only in the self-test".into()),
  }
}

fn check_selftest_path(path: &str) -> Result<(), String> {
  selftest_path(env::var("NOTWIK_SELFTEST").ok().as_deref(), path)
}

#[tauri::command]
fn read_note(path: String) -> Result<String, String> {
  check_selftest_path(&path)?;
  fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn write_note(path: String, content: String) -> Result<(), String> {
  check_selftest_path(&path)?;
  fs::write(&path, content).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn selftest_finish(app: tauri::AppHandle, report: String, ok: bool) {
  println!("{report}");
  app.exit(if ok { 0 } else { 1 });
}

/// Restarts the app (after a language change); the caller has saved or discarded the open notes before.
#[tauri::command]
fn app_restart(app: tauri::AppHandle) {
  // restart() does not run the exit handler, and the new process would find the ports taken.
  services::stop_all(&app);
  app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  if let Some(code) = paths::handle_cli() {
    std::process::exit(code);
  }
  paths::migrate_legacy();
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .manage(doc_root::DocRootState::default())
    .manage(settings::SettingsState::default())
    .manage(settings::ChosenProgram::default())
    .manage(services::Services::default())
    .manage(semantic_install::SemanticInstall::default())
    .setup(|app| {
      // The window is made here rather than from the config alone, so that the webview keeps its data in the chosen data folder (D63).
      let config = app.config().app.windows.first().ok_or("no window in tauri.conf.json")?.clone();
      tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?.data_directory(paths::webview_dir()?).build()?;
      // Enabled services start with the app (D51); ones left behind by a killed run are ended first.
      services::end_leftovers(app.handle());
      services::apply(app.handle());
      Ok(())
    })
    .register_uri_scheme_protocol("docroot", |ctx, request| doc_root::serve(&ctx.app_handle().state(), request.uri().path()))
    .invoke_handler(tauri::generate_handler![
      load_note,
      read_note,
      write_note,
      selftest_finish,
      app_restart,
      dropped::read_dropped_image,
      index_cache::index_load,
      index_cache::index_save,
      settings::settings_doc_root,
      settings::settings_set_doc_root,
      settings::settings_author,
      settings::settings_set_author,
      settings::settings_tabs,
      settings::settings_set_tabs,
      settings::settings_autosave,
      settings::settings_set_autosave,
      settings::settings_check_updates,
      settings::settings_set_check_updates,
      settings::settings_navigation,
      settings::settings_set_navigation,
      settings::settings_tag_sort,
      settings::settings_set_tag_sort,
      settings::settings_theme,
      settings::settings_language,
      settings::settings_set_language,
      settings::settings_semantic,
      settings::settings_set_semantic,
      settings::semantic_choose_program,
      settings::settings_mcp,
      settings::settings_set_mcp,
      services::services_status,
      services::mcp_usage_log_default,
      services::mcp_token,
      services::semantic_connection,
      settings::settings_set_theme,
      themes::themes_list,
      themes::theme_read,
      themes::theme_install,
      themes::themes_dir_open,
      paths::paths_info,
      paths::paths_open,
      semantic_install::semantic_install,
      semantic_install::semantic_install_status,
      doc_root::doc_root_choose,
      doc_root::doc_root_open,
      doc_root::doc_root_list,
      doc_root::doc_root_read,
      doc_root::doc_root_write,
      doc_root::doc_root_write_binary,
      doc_root::doc_root_mkdir,
      doc_root::doc_root_copy,
      doc_root::doc_root_rename,
      doc_root::doc_root_remove,
      doc_root::doc_root_watch,
      doc_root::doc_root_unwatch,
    ])
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      if let tauri::RunEvent::Exit = event {
        services::stop_all(app);
      }
    });
}

#[cfg(test)]
mod tests {
  #[test]
  fn self_test_file_commands_accept_only_the_output_file() {
    assert!(super::selftest_path(None, "/tmp/out.html").is_err());
    assert!(super::selftest_path(Some(""), "").is_err());
    assert!(super::selftest_path(Some("/tmp/out.html"), "/etc/passwd").is_err());
    assert!(super::selftest_path(Some("/tmp/out.html"), "/tmp/out.html").is_ok());
  }
}
