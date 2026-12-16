// Installs the optional semantic search from the settings (T130): runs install-semantic.sh / .ps1 in the background,
// writes its output to logs/semantic-install.log and, when the script reports NOTWIK_SEMANTIC_EXE=<path>, saves the path
// in the settings and applies the services again.
use std::{
  fs::{self, File},
  io::{Read, Seek, SeekFrom},
  path::{Path, PathBuf},
  process::{Command, Stdio},
  sync::Mutex,
};
use tauri::{AppHandle, Manager};

const SCRIPT: &str = if cfg!(windows) { "install-semantic.ps1" } else { "install-semantic.sh" };
const RESULT_PREFIX: &str = "NOTWIK_SEMANTIC_EXE=";
const LOG: &str = "semantic-install.log";

#[derive(serde::Serialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum InstallState {
  #[default]
  Idle,
  Running,
  Done,
  Failed,
}

/// State of the install; `detail` = the last output line while running, the program path when done, the reason when failed.
#[derive(serde::Serialize, Clone, Default)]
pub struct InstallStatus {
  state: InstallState,
  detail: String,
}

#[derive(Default)]
pub struct SemanticInstall(Mutex<InstallStatus>);

/// The script shipped with the app (next to it on Windows, in the resource folder of the .deb), else the repository's.
fn script(app: &AppHandle) -> Result<PathBuf, String> {
  if let Some(path) = crate::services::beside_exe(SCRIPT) {
    return Ok(path);
  }
  if let Some(path) = app.path().resource_dir().ok().map(|dir| dir.join(SCRIPT)).filter(|p| p.is_file()) {
    return Ok(path);
  }
  let path = crate::services::repo_root().join("packages/semantic/install").join(SCRIPT);
  if path.is_file() { Ok(path) } else { Err(format!("{SCRIPT} not found next to the app nor in {}", path.display())) }
}

fn command(app: &AppHandle, script: &Path) -> Command {
  let mut command = if cfg!(windows) {
    let mut c = Command::new("powershell");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]).arg(script);
    c
  } else {
    let mut c = Command::new("sh");
    c.arg(script);
    c
  };
  // A release installs the sidecar of its own version (tag vX.Y.Z); a dev build takes the repository or master.
  if !cfg!(debug_assertions) {
    command.env("NOTWIK_SEMANTIC_REF", format!("v{}", app.package_info().version));
  }
  crate::services::no_window(&mut command);
  command
}

/// The program path the script printed last, if any.
fn reported_path(output: &str) -> Option<String> {
  output.lines().rev().find_map(|line| line.trim().strip_prefix(RESULT_PREFIX)).map(|p| p.trim().to_string()).filter(|p| !p.is_empty())
}

fn last_line(output: &str) -> String {
  output.lines().rev().map(str::trim).find(|l| !l.is_empty()).unwrap_or_default().to_string()
}

fn set(app: &AppHandle, state: InstallState, detail: String) {
  *app.state::<SemanticInstall>().0.lock().unwrap() = InstallStatus { state, detail };
}

/// Starts the install unless one is running; the result is read with semantic_install_status.
#[tauri::command]
pub fn semantic_install(app: AppHandle) -> Result<(), String> {
  {
    let install = app.state::<SemanticInstall>();
    let mut status = install.0.lock().unwrap();
    if status.state == InstallState::Running {
      return Ok(());
    }
    *status = InstallStatus { state: InstallState::Running, detail: String::new() };
  }
  let started = (|| -> Result<(std::process::Child, PathBuf), String> {
    let log = crate::services::log_file(&app, LOG)?;
    let out = File::create(&log).map_err(|e| format!("{}: {e}", log.display()))?;
    let err = out.try_clone().map_err(|e| e.to_string())?;
    let child = command(&app, &script(&app)?).stdin(Stdio::null()).stdout(out).stderr(err).spawn().map_err(|e| format!("cannot start {SCRIPT}: {e}"))?;
    Ok((child, log))
  })();
  let (mut child, log) = match started {
    Ok(v) => v,
    Err(e) => {
      set(&app, InstallState::Failed, e.clone());
      return Err(e);
    }
  };
  std::thread::spawn(move || {
    let status = child.wait();
    let output = fs::read_to_string(&log).unwrap_or_default();
    match (status, reported_path(&output)) {
      (Ok(s), Some(path)) if s.success() => match crate::settings::set_semantic_executable(&app, &path) {
        Ok(()) => {
          crate::services::apply(&app);
          set(&app, InstallState::Done, path);
        }
        Err(e) => set(&app, InstallState::Failed, e),
      },
      (Ok(s), _) => set(&app, InstallState::Failed, format!("{SCRIPT} ended ({s}): {} — see {}", last_line(&output), log.display())),
      (Err(e), _) => set(&app, InstallState::Failed, e.to_string()),
    }
  });
  Ok(())
}

fn read_log_tail(path: &Path) -> String {
  let Ok(mut file) = File::open(path) else { return String::new() };
  let len = file.metadata().map(|m| m.len()).unwrap_or(0);
  let _ = file.seek(SeekFrom::Start(len.saturating_sub(4096)));
  let mut buf = Vec::new();
  let _ = file.read_to_end(&mut buf);
  String::from_utf8_lossy(&buf).into_owned()
}

#[tauri::command]
pub fn semantic_install_status(app: AppHandle) -> InstallStatus {
  let mut status = app.state::<SemanticInstall>().0.lock().unwrap().clone();
  // While running, the last line of the log shows the progress (read only the tail, not the whole file).
  if status.state == InstallState::Running {
    if let Ok(log) = crate::services::log_file(&app, LOG) {
      status.detail = last_line(&read_log_tail(&log));
    }
  }
  status
}

#[cfg(test)]
mod tests {
  #[test]
  fn the_last_reported_path_wins() {
    assert_eq!(super::reported_path("x\nNOTWIK_SEMANTIC_EXE=/a/b\n"), Some("/a/b".into()));
    assert_eq!(super::reported_path("NOTWIK_SEMANTIC_EXE=/old\nNOTWIK_SEMANTIC_EXE=C:\\new\\n.exe\r\n"), Some("C:\\new\\n.exe".into()));
    assert_eq!(super::reported_path("failed\n"), None);
    assert_eq!(super::reported_path("NOTWIK_SEMANTIC_EXE=\n"), None);
  }

  #[test]
  fn last_non_empty_line() {
    assert_eq!(super::last_line("a\nb\n\n  \n"), "b");
    assert_eq!(super::last_line(""), "");
  }
}
