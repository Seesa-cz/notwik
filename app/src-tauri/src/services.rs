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
const USAGE_LOG: &str = "mcp-usage.jsonl";
pub const DEFAULT_MCP_PORT: u16 = 7732;
const MAX_LOG: u64 = 5 * 1024 * 1024;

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
pub(crate) fn repo_root() -> PathBuf {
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

/// A file shipped next to the app's executable (installed or portable app, D62).
pub(crate) fn beside_exe(name: &str) -> Option<PathBuf> {
  std::env::current_exe().ok()?.parent().map(|dir| dir.join(name)).filter(|path| path.is_file())
}

/// The MCP server as a single executable next to the app (T130), else the bundle of the repository run by node.
fn mcp_command(repo: &Path) -> Result<Command, String> {
  if let Some(exe) = beside_exe(if cfg!(windows) { "notwik-mcp.exe" } else { "notwik-mcp" }) {
    return Ok(Command::new(exe));
  }
  let bundle = mcp_bundle(repo);
  if !bundle.exists() {
    return Err(format!("notwik-mcp not found next to the app, nor {}: run `npm run build -w @notwik/mcp`", bundle.display()));
  }
  let mut command = Command::new("node");
  command.arg(bundle);
  Ok(command)
}

fn data_dir(_app: &AppHandle) -> Result<PathBuf, String> {
  Ok(crate::paths::paths()?.data)
}

fn token_file(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(data_dir(app)?.join("semantic").join("token"))
}

/// The access token of the local MCP server, used when the settings ask for one (T202).
fn mcp_token_file(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(data_dir(app)?.join("mcp-token"))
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

/// The processes the app started are written down, so that ones left behind when the app was killed or crashed can be ended at the next start.
fn pid_file(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(data_dir(app)?.join("services.pids"))
}

fn read_pids(path: &Path) -> Vec<(String, u32)> {
  let text = fs::read_to_string(path).unwrap_or_default();
  text.lines().filter_map(|l| l.split_once(' ')).filter_map(|(name, pid)| Some((name.to_string(), pid.parse().ok()?))).collect()
}

fn write_pids(path: &Path, pids: &[(String, u32)]) {
  let text: String = pids.iter().map(|(name, pid)| format!("{name} {pid}\n")).collect();
  if let Some(dir) = path.parent() {
    let _ = fs::create_dir_all(dir);
  }
  let _ = fs::write(path, text);
}

/// Notes the process of a service (None = it ended).
fn remember(app: &AppHandle, name: &str, pid: Option<u32>) {
  let Ok(path) = pid_file(app) else { return };
  let mut pids = read_pids(&path);
  pids.retain(|(n, _)| n != name);
  if let Some(pid) = pid {
    pids.push((name.to_string(), pid));
  }
  write_pids(&path, &pids);
}

/// What a process of each service looks like on the command line; a recycled pid of another program is left alone.
fn marker(name: &str) -> &'static str {
  // notwik-mcp matches both the single executable and the repository bundle notwik-mcp.mjs.
  if name == "semantic" { "notwik-semantic" } else { "notwik-mcp" }
}

#[cfg(unix)]
fn end_stale(name: &str, pid: u32) {
  let args = Command::new("ps").args(["-o", "args=", "-p", &pid.to_string()]).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
  if args.contains(marker(name)) {
    let _ = Command::new("kill").arg(pid.to_string()).status();
  }
}

/// Windows: the command line comes from WMI; the whole tree is ended, since the sidecar's launcher runs Python as a child.
/// Windows: a console program started from the GUI app (windows_subsystem) would open its own console window.
#[cfg(windows)]
pub(crate) fn no_window(command: &mut Command) -> &mut Command {
  use std::os::windows::process::CommandExt;
  const CREATE_NO_WINDOW: u32 = 0x0800_0000;
  command.creation_flags(CREATE_NO_WINDOW)
}

#[cfg(not(windows))]
pub(crate) fn no_window(command: &mut Command) -> &mut Command {
  command
}

#[cfg(windows)]
fn end_stale(name: &str, pid: u32) {
  let query = format!("(Get-CimInstance Win32_Process -Filter 'ProcessId={pid}').CommandLine");
  let args = no_window(Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &query]))
    .output()
    .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
    .unwrap_or_default();
  if args.contains(marker(name)) {
    let _ = no_window(Command::new("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"])).output();
  }
}

#[cfg(not(any(unix, windows)))]
fn end_stale(_name: &str, _pid: u32) {}

/// Windows: the services run in one job object that Windows ends together with the app, however the app ends (a closed
/// console of `tauri dev`, a crash, Task Manager), with their own children (the sidecar launcher runs Python). The job
/// handle is never closed by hand; the system closes it when the app's process goes. end_leftovers stays as the fallback (D79).
#[cfg(windows)]
fn bind_to_app(child: &Child) {
  use std::os::windows::io::AsRawHandle;
  use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
  let job = app_job();
  if job != 0 {
    unsafe {
      AssignProcessToJobObject(job as _, child.as_raw_handle() as _);
    }
  }
}

/// The app's job object, made on first use. The handle as usize: raw pointers are not Sync. 0 = no job could be made; the
/// services then run unbound.
#[cfg(windows)]
fn app_job() -> usize {
  use std::sync::OnceLock;
  use windows_sys::Win32::System::JobObjects::{
    CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
  };
  static JOB: OnceLock<usize> = OnceLock::new();
  *JOB.get_or_init(|| unsafe {
    let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
    if job.is_null() {
      return 0;
    }
    let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    let size = std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32;
    if SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits as *const _ as *const _, size) == 0 {
      return 0;
    }
    job as usize
  })
}

#[cfg(not(windows))]
fn bind_to_app(_child: &Child) {}

/// At startup: ends services a previous run left behind.
pub fn end_leftovers(app: &AppHandle) {
  let Ok(path) = pid_file(app) else { return };
  let pids = read_pids(&path);
  if pids.is_empty() {
    return;
  }
  for (name, pid) in pids {
    end_stale(&name, pid);
  }
  write_pids(&path, &[]);
  // The ended processes need a moment to free their ports.
  std::thread::sleep(std::time::Duration::from_millis(300));
}

pub(crate) fn log_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
  let dir = data_dir(app)?.join("logs");
  fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
  Ok(dir.join(name))
}

/// The sidecar the settings name (installed by the install script, T130), else the one of the repository checkout.
fn semantic_spec(app: &AppHandle, executable: &str) -> Result<Spec, String> {
  let exe = if executable.is_empty() { sidecar_exe(&repo_root()) } else { PathBuf::from(executable) };
  if !exe.exists() {
    return Err(format!("{} not found: install semantic search in the settings", exe.display()));
  }
  let token = token_file(app)?;
  ensure_token(&token)?;
  let data = token.parent().ok_or("no data folder")?.to_path_buf();
  let mut command = Command::new(&exe);
  command.arg("serve").arg("--data").arg(&data).arg("--port").arg(SEMANTIC_PORT.to_string());
  Ok(Spec { key: format!("{}|{}", exe.display(), data.display()), command, log: log_file(app, "semantic.log")? })
}

/// The usage log file the MCP server writes, None when the log is off (D52).
fn usage_log_file(app: &AppHandle, mcp: &crate::settings::Mcp) -> Result<Option<PathBuf>, String> {
  if !mcp.usage_log {
    return Ok(None);
  }
  if mcp.usage_log_path.is_empty() { Ok(Some(log_file(app, USAGE_LOG)?)) } else { Ok(Some(PathBuf::from(&mcp.usage_log_path))) }
}

fn mcp_spec(app: &AppHandle, doc_root: Option<&str>, mcp: &crate::settings::Mcp, semantic: bool) -> Result<Spec, String> {
  let (port, write_dir) = (mcp.port, mcp.write_dir.as_str());
  let usage = usage_log_file(app, mcp)?;
  let mut command = mcp_command(&repo_root())?;
  let root = doc_root.filter(|r| Path::new(r).is_dir()).ok_or("open a folder first")?;
  command.arg("--http").arg(root).env("NOTWIK_MCP_PORT", port.to_string()).env("NOTWIK_WRITE_DIR", write_dir);
  if let Some(usage) = &usage {
    command.env("NOTWIK_USAGE_LOG", usage);
  }
  if semantic {
    let token = token_file(app)?;
    ensure_token(&token)?;
    command.env("NOTWIK_SEMANTIC_TOKEN_FILE", &token);
  }
  if mcp.require_token {
    let token = mcp_token_file(app)?;
    ensure_token(&token)?;
    command.env("NOTWIK_MCP_TOKEN_FILE", &token);
  }
  Ok(Spec { key: format!("{root}|{port}|{write_dir}|{semantic}|{}|{}", mcp.require_token, usage.as_ref().map(|p| p.display().to_string()).unwrap_or_default()), command, log: log_file(app, "mcp.log")? })
}

/// A log that has grown past `max` bytes starts anew; one older file is kept. Runs before a service starts, so nobody has the file open.
fn rotate(log: &Path, max: u64) {
  if fs::metadata(log).is_ok_and(|m| m.len() > max) {
    let _ = fs::rename(log, log.with_extension("log.1"));
  }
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
fn reconcile(slot: &mut Slot, want: Result<Option<Spec>, String>, record: &dyn Fn(Option<u32>)) {
  reap(slot);
  if slot.child.is_none() {
    record(None);
  }
  match want {
    Ok(None) => {
      stop(slot);
      record(None);
      slot.problem = None;
    }
    Err(problem) => {
      stop(slot);
      record(None);
      slot.problem = Some(problem);
    }
    Ok(Some(mut spec)) => {
      if slot.child.is_some() && slot.key.as_deref() == Some(&spec.key) {
        return;
      }
      stop(slot);
      record(None);
      rotate(&spec.log, MAX_LOG);
      let log = OpenOptions::new().create(true).append(true).open(&spec.log);
      let (out, err) = match log.and_then(|f| f.try_clone().map(|c| (f, c))) {
        Ok((a, b)) => (Stdio::from(a), Stdio::from(b)),
        Err(_) => (Stdio::null(), Stdio::null()),
      };
      match no_window(&mut spec.command).stdin(Stdio::null()).stdout(out).stderr(err).spawn() {
        Ok(child) => {
          bind_to_app(&child);
          record(Some(child.id()));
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
  let semantic_want = if wanted.semantic { semantic_spec(app, &wanted.semantic_executable).map(Some) } else { Ok(None) };
  reconcile(&mut services.semantic.lock().unwrap(), semantic_want, &|pid| remember(app, "semantic", pid));
  let mcp_want = if wanted.mcp.enabled {
    mcp_spec(app, wanted.doc_root.as_deref(), &wanted.mcp, wanted.semantic).map(Some)
  } else {
    Ok(None)
  };
  reconcile(&mut services.mcp.lock().unwrap(), mcp_want, &|pid| remember(app, "mcp", pid));
}

pub fn stop_all(app: &AppHandle) {
  let services = app.state::<Services>();
  stop(&mut services.semantic.lock().unwrap());
  stop(&mut services.mcp.lock().unwrap());
  remember(app, "semantic", None);
  remember(app, "mcp", None);
}

#[tauri::command]
pub fn services_status(app: AppHandle) -> Result<ServicesStatus, String> {
  let wanted = crate::settings::services_wanted(&app)?;
  let services = app.state::<Services>();
  let semantic = info(&mut services.semantic.lock().unwrap(), wanted.semantic);
  let mcp = info(&mut services.mcp.lock().unwrap(), wanted.mcp.enabled);
  Ok(ServicesStatus { semantic, mcp })
}

/// Where the usage log goes when the path in the settings is empty (shown as a hint in the settings).
#[tauri::command]
pub fn mcp_usage_log_default(app: AppHandle) -> Result<String, String> {
  Ok(data_dir(&app)?.join("logs").join(USAGE_LOG).display().to_string())
}

/// The access token of the local MCP server, for the copy button in the settings (T202).
#[tauri::command]
pub fn mcp_token(app: AppHandle) -> Result<String, String> {
  ensure_token(&mcp_token_file(&app)?)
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

  #[cfg(unix)]
  fn sleeper() -> Command {
    let mut c = Command::new("sleep");
    c.arg("30");
    c
  }

  #[test]
  fn a_grown_log_starts_anew_and_one_older_file_is_kept() {
    let dir = tempfile::tempdir().unwrap();
    let log = dir.path().join("mcp.log");
    rotate(&log, 3);
    fs::write(&log, "abc").unwrap();
    rotate(&log, 3);
    assert!(log.exists());
    fs::write(&log, "abcd").unwrap();
    rotate(&log, 3);
    assert!(!log.exists());
    assert_eq!(fs::read_to_string(dir.path().join("mcp.log.1")).unwrap(), "abcd");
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
    reconcile(&mut slot, Ok(Some(spec("a"))), &|_| {});
    let pid = slot.child.as_ref().unwrap().id();
    reconcile(&mut slot, Ok(Some(spec("a"))), &|_| {});
    assert_eq!(slot.child.as_ref().unwrap().id(), pid, "same settings keep the process");
    reconcile(&mut slot, Ok(Some(spec("b"))), &|_| {});
    assert_ne!(slot.child.as_ref().unwrap().id(), pid, "changed settings restart it");
    assert_eq!(info(&mut slot, true).state, "running");
    reconcile(&mut slot, Ok(None), &|_| {});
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
    reconcile(&mut slot, Ok(Some(Spec { key: "k".into(), command, log: dir.path().join("m.log") })), &|_| {});
    for _ in 0..50 {
      if info(&mut slot, true).state != "running" { break; }
      std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let shown = info(&mut slot, true);
    assert_eq!(shown.state, "failed");
    assert!(shown.detail.contains("port 7732 is taken"), "{}", shown.detail);
    assert_eq!(info(&mut slot, false).state, "off", "a disabled service shows no old problem");
  }

  #[cfg(windows)]
  #[test]
  fn a_service_process_is_put_into_the_app_job() {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::JobObjects::IsProcessInJob;
    let mut child = no_window(Command::new("cmd").args(["/c", "ping -n 30 127.0.0.1 >nul"])).spawn().unwrap();
    bind_to_app(&child);
    let mut inside = 0;
    let ok = unsafe { IsProcessInJob(child.as_raw_handle() as _, app_job() as _, &mut inside) };
    let _ = child.kill();
    let _ = child.wait();
    assert_ne!(app_job(), 0);
    assert_ne!(ok, 0);
    assert_ne!(inside, 0);
  }

  #[test]
  fn pids_are_written_and_read_back() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("sub").join("services.pids");
    write_pids(&path, &[("mcp".into(), 12), ("semantic".into(), 34)]);
    assert_eq!(read_pids(&path), vec![("mcp".to_string(), 12), ("semantic".to_string(), 34)]);
    write_pids(&path, &[]);
    assert!(read_pids(&path).is_empty());
    assert!(read_pids(&dir.path().join("none")).is_empty());
  }

  #[cfg(unix)]
  #[test]
  fn a_leftover_is_ended_only_when_the_command_line_matches() {
    let alive = |c: &mut Child| c.try_wait().unwrap().is_none();
    let mut mine = Command::new("sh").args(["-c", "sleep 30 # notwik-mcp.mjs"]).spawn().unwrap();
    let mut other = Command::new("sleep").arg("30").spawn().unwrap();
    end_stale("mcp", mine.id());
    end_stale("mcp", other.id());
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert!(!alive(&mut mine), "a process that looks like the MCP server is ended");
    assert!(alive(&mut other), "an unrelated process with a recycled pid is left alone");
    let _ = other.kill();
  }

  #[cfg(windows)]
  #[test]
  fn a_leftover_is_ended_only_when_the_command_line_matches() {
    let alive = |c: &mut Child| c.try_wait().unwrap().is_none();
    let mut mine = Command::new("cmd").args(["/c", "ping -n 30 127.0.0.1 >nul & rem notwik-mcp.mjs"]).spawn().unwrap();
    let mut other = Command::new("ping").args(["-n", "30", "127.0.0.1"]).stdout(Stdio::null()).spawn().unwrap();
    end_stale("mcp", mine.id());
    end_stale("mcp", other.id());
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert!(!alive(&mut mine), "a process that looks like the MCP server is ended");
    assert!(alive(&mut other), "an unrelated process with a recycled pid is left alone");
    let _ = other.kill();
  }

  #[test]
  fn a_problem_is_shown_and_nothing_runs() {
    let mut slot = Slot::default();
    reconcile(&mut slot, Err("open a folder first".into()), &|_| {});
    assert!(slot.child.is_none());
    assert_eq!(info(&mut slot, true), ServiceInfo { state: "failed", detail: "open a folder first".into() });
  }
}
