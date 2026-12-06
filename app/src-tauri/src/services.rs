// The optional background services of the app (D51): the semantic search sidecar and the MCP server. The app starts them when
// they are enabled in the settings, restarts the MCP server when the DocRoot changes, and stops both when it exits.
// Development setup: the executables are looked up in the repository checkout (NOTWIK_REPO overrides the location).
use std::{
  fs::{self, File, OpenOptions},
  io::{Read, Seek, SeekFrom},
  path::{Path, PathBuf},
  process::{Child, Command, Stdio},
  sync::Mutex,
};
use tauri::{AppHandle, Manager};

pub const SEMANTIC_PORT: u16 = 7731;
pub const DEFAULT_MCP_PORT: u16 = 7732;

/// One service: its process, what it was started with (a different setting means a restart) and why it is not running.
#[derive(Default)]
struct Slot {
  child: Option<Child>,
  key: Option<String>,
  log: Option<PathBuf>,
  problem: Option<String>,
}

#[derive(Default)]
pub struct Services {
  semantic: Mutex<Slot>,
  mcp: Mutex<Slot>,
}

/// What a service should run as, or why it cannot.
struct Spec {
  key: String,
  command: Command,
  log: PathBuf,
}

#[derive(serde::Serialize, Clone, PartialEq, Debug)]
pub struct ServiceInfo {
  /// "off", "running" or "failed".
  state: &'static str,
  detail: String,
}

#[derive(serde::Serialize)]
pub struct ServicesStatus {
  semantic: ServiceInfo,
  mcp: ServiceInfo,
}

#[derive(serde::Serialize)]
pub struct SemanticConnection {
  url: String,
  token: String,
}

/// The repository checkout the services are run from.
fn repo_root() -> PathBuf {
  if let Ok(path) = std::env::var("NOTWIK_REPO") {
    return PathBuf::from(path);
  }
  Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(2).map(Path::to_path_buf).unwrap_or_default()
}

fn sidecar_exe(repo: &Path) -> PathBuf {
  let venv = repo.join("packages/semantic/.venv");
  if cfg!(windows) { venv.join("Scripts/notwik-semantic.exe") } else { venv.join("bin/notwik-semantic") }
}

fn mcp_bundle(repo: &Path) -> PathBuf {
  repo.join("packages/mcp/dist/notwik-mcp.mjs")
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().app_data_dir().map_err(|e| e.to_string())?)
}

fn token_file(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(data_dir(app)?.join("semantic").join("token"))
}

/// The token is made by the app before any service starts, so the sidecar and the MCP server always read the same one.
fn ensure_token(path: &Path) -> Result<String, String> {
  if let Ok(text) = fs::read_to_string(path) {
    if !text.trim().is_empty() {
      return Ok(text.trim().to_string());
    }
  }
  let mut bytes = [0u8; 24];
  getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
  let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
  }
  fs::write(path, &token).map_err(|e| format!("{}: {e}", path.display()))?;
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
  }
  Ok(token)
}

fn log_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
  let dir = data_dir(app)?.join("logs");
  fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
  Ok(dir.join(name))
}

fn semantic_spec(app: &AppHandle) -> Result<Spec, String> {
  let exe = sidecar_exe(&repo_root());
  if !exe.exists() {
    return Err(format!("{} not found: run `uv sync` in packages/semantic", exe.display()));
  }
  let token = token_file(app)?;
  ensure_token(&token)?;
  let data = token.parent().ok_or("no data folder")?.to_path_buf();
  let mut command = Command::new(&exe);
  command.arg("serve").arg("--data").arg(&data).arg("--port").arg(SEMANTIC_PORT.to_string());
  Ok(Spec { key: format!("{}|{}", exe.display(), data.display()), command, log: log_file(app, "semantic.log")? })
}

fn mcp_spec(app: &AppHandle, doc_root: Option<&str>, port: u16, write_dir: &str, semantic: bool) -> Result<Spec, String> {
  let bundle = mcp_bundle(&repo_root());
  if !bundle.exists() {
    return Err(format!("{} not found: run `npm run build -w @notwik/mcp`", bundle.display()));
  }
  let root = doc_root.filter(|r| Path::new(r).is_dir()).ok_or("open a folder first")?;
  let mut command = Command::new("node");
  command.arg(&bundle).arg("--http").arg(root).env("NOTWIK_MCP_PORT", port.to_string()).env("NOTWIK_WRITE_DIR", write_dir);
  if semantic {
    let token = token_file(app)?;
    ensure_token(&token)?;
    command.env("NOTWIK_SEMANTIC_TOKEN_FILE", &token);
  }
  Ok(Spec { key: format!("{root}|{port}|{write_dir}|{semantic}"), command, log: log_file(app, "mcp.log")? })
}

/// The last lines of a log, for the reason a service stopped.
fn log_tail(path: &Path) -> String {
  let Ok(mut file) = File::open(path) else { return String::new() };
  let len = file.metadata().map(|m| m.len()).unwrap_or(0);
  let _ = file.seek(SeekFrom::Start(len.saturating_sub(600)));
  let mut text = String::new();
  let _ = file.read_to_string(&mut text);
  text.lines().rev().filter(|l| !l.trim().is_empty()).take(3).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | ")
}

fn stop(slot: &mut Slot) {
  if let Some(mut child) = slot.child.take() {
    let _ = child.kill();
    let _ = child.wait();
  }
  slot.key = None;
}

/// Notices a process that ended by itself (e.g. a taken port) and remembers why.
fn reap(slot: &mut Slot) {
  let Some(child) = slot.child.as_mut() else { return };
  if let Ok(Some(status)) = child.try_wait() {
    let tail = slot.log.as_deref().map(log_tail).unwrap_or_default();
    slot.problem = Some(format!("stopped ({status}){}", if tail.is_empty() { String::new() } else { format!(": {tail}") }));
    slot.child = None;
    slot.key = None;
  }
}

/// Brings one service in line with what is wanted: nothing, a problem to show, or a process.
fn reconcile(slot: &mut Slot, want: Result<Option<Spec>, String>) {
  reap(slot);
  match want {
    Ok(None) => {
      stop(slot);
      slot.problem = None;
    }
    Err(problem) => {
      stop(slot);
      slot.problem = Some(problem);
    }
    Ok(Some(mut spec)) => {
      if slot.child.is_some() && slot.key.as_deref() == Some(&spec.key) {
        return;
      }
      stop(slot);
      let log = OpenOptions::new().create(true).append(true).open(&spec.log);
      let (out, err) = match log.and_then(|f| f.try_clone().map(|c| (f, c))) {
        Ok((a, b)) => (Stdio::from(a), Stdio::from(b)),
        Err(_) => (Stdio::null(), Stdio::null()),
      };
      match spec.command.stdin(Stdio::null()).stdout(out).stderr(err).spawn() {
        Ok(child) => {
          slot.child = Some(child);
          slot.key = Some(spec.key);
          slot.log = Some(spec.log);
          slot.problem = None;
        }
        Err(e) => slot.problem = Some(format!("cannot start: {e}")),
      }
    }
  }
}

fn info(slot: &mut Slot, enabled: bool) -> ServiceInfo {
  reap(slot);
  if slot.child.is_some() {
    return ServiceInfo { state: "running", detail: String::new() };
  }
  match (&slot.problem, enabled) {
    (Some(problem), true) => ServiceInfo { state: "failed", detail: problem.clone() },
    _ => ServiceInfo { state: "off", detail: String::new() },
  }
}

/// Starts, stops or restarts the services as the settings say; called at startup and after every change of the settings or the DocRoot.
pub fn apply(app: &AppHandle) {
  let Ok(wanted) = crate::settings::services_wanted(app) else { return };
  let services = app.state::<Services>();
  let semantic_want = if wanted.semantic { semantic_spec(app).map(Some) } else { Ok(None) };
  reconcile(&mut services.semantic.lock().unwrap(), semantic_want);
  let mcp_want = if wanted.mcp.enabled {
    mcp_spec(app, wanted.doc_root.as_deref(), wanted.mcp.port, &wanted.mcp.write_dir, wanted.semantic).map(Some)
  } else {
    Ok(None)
  };
  reconcile(&mut services.mcp.lock().unwrap(), mcp_want);
}

pub fn stop_all(app: &AppHandle) {
  let services = app.state::<Services>();
  stop(&mut services.semantic.lock().unwrap());
  stop(&mut services.mcp.lock().unwrap());
}

#[tauri::command]
pub fn services_status(app: AppHandle) -> Result<ServicesStatus, String> {
  let wanted = crate::settings::services_wanted(&app)?;
  let services = app.state::<Services>();
  let semantic = info(&mut services.semantic.lock().unwrap(), wanted.semantic);
  let mcp = info(&mut services.mcp.lock().unwrap(), wanted.mcp.enabled);
  Ok(ServicesStatus { semantic, mcp })
}

/// Where and how the app talks to the semantic service it started; None while the service is off.
#[tauri::command]
pub fn semantic_connection(app: AppHandle) -> Result<Option<SemanticConnection>, String> {
  if !crate::settings::services_wanted(&app)?.semantic {
    return Ok(None);
  }
  let token = ensure_token(&token_file(&app)?)?;
  Ok(Some(SemanticConnection { url: format!("http://127.0.0.1:{SEMANTIC_PORT}"), token }))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn sleeper() -> Command {
    let mut c = Command::new("sleep");
    c.arg("30");
    c
  }

  #[test]
  fn token_is_made_once_and_kept() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("semantic").join("token");
    let first = ensure_token(&path).unwrap();
    assert_eq!(first.len(), 48);
    assert_eq!(ensure_token(&path).unwrap(), first);
  }

  #[cfg(unix)]
  #[test]
  fn a_service_starts_stays_while_unchanged_restarts_on_change_and_stops() {
    let dir = tempfile::tempdir().unwrap();
    let spec = |key: &str| Spec { key: key.into(), command: sleeper(), log: dir.path().join("x.log") };
    let mut slot = Slot::default();
    reconcile(&mut slot, Ok(Some(spec("a"))));
    let pid = slot.child.as_ref().unwrap().id();
    reconcile(&mut slot, Ok(Some(spec("a"))));
    assert_eq!(slot.child.as_ref().unwrap().id(), pid, "same settings keep the process");
    reconcile(&mut slot, Ok(Some(spec("b"))));
    assert_ne!(slot.child.as_ref().unwrap().id(), pid, "changed settings restart it");
    assert_eq!(info(&mut slot, true).state, "running");
    reconcile(&mut slot, Ok(None));
    assert!(slot.child.is_none());
    assert_eq!(info(&mut slot, false).state, "off");
  }

  #[cfg(unix)]
  #[test]
  fn a_process_that_ends_by_itself_is_reported_with_the_end_of_its_log() {
    let dir = tempfile::tempdir().unwrap();
    let mut command = Command::new("sh");
    command.args(["-c", "echo 'port 7732 is taken' >&2; exit 3"]);
    let mut slot = Slot::default();
    reconcile(&mut slot, Ok(Some(Spec { key: "k".into(), command, log: dir.path().join("m.log") })));
    for _ in 0..50 {
      if info(&mut slot, true).state != "running" { break; }
      std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let shown = info(&mut slot, true);
    assert_eq!(shown.state, "failed");
    assert!(shown.detail.contains("port 7732 is taken"), "{}", shown.detail);
    assert_eq!(info(&mut slot, false).state, "off", "a disabled service shows no old problem");
  }

  #[test]
  fn a_problem_is_shown_and_nothing_runs() {
    let mut slot = Slot::default();
    reconcile(&mut slot, Err("open a folder first".into()));
    assert!(slot.child.is_none());
    assert_eq!(info(&mut slot, true), ServiceInfo { state: "failed", detail: "open a folder first".into() });
  }
}
