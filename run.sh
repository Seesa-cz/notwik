#!/usr/bin/env bash
# Linux launcher (D49). Usage:
#   ./run.sh [gui]            start the MCP daemon if it is not running, then the GUI (tauri dev)
#   ./run.sh start [DocRoot]  start the MCP daemon in the background (http://127.0.0.1:7732/mcp)
#   ./run.sh stop | status    stop / inspect the daemon
#   ./run.sh serve [DocRoot]  run the daemon in the foreground
#   ./run.sh mcp [DocRoot]    run the MCP server on stdio instead
# DocRoot: the argument, $NOTWIK_DOCROOT, or the one last opened in the GUI. Semantic search: set NOTWIK_SEMANTIC_TOKEN or NOTWIK_SEMANTIC_TOKEN_FILE.
set -euo pipefail
cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

bundle=packages/mcp/dist/notwik-mcp.mjs
port=${NOTWIK_MCP_PORT:-7732}
state=${XDG_STATE_HOME:-$HOME/.local/state}/notwik
pidfile=$state/mcp.pid
logfile=$state/mcp.log

# stdout must stay clean in mcp mode (it carries the protocol), so setup talks on stderr.
prepare() {
  # Reinstall packages only when they are missing or the lock file is newer than the install.
  if [[ ! -d node_modules || package-lock.json -nt node_modules/.package-lock.json ]]; then
    npm ci >&2
  fi
  # The bundle is rebuilt only when a source of core or mcp is newer than it.
  if [[ ! -f $bundle || -n $(find packages/core/src packages/mcp/src -type f -newer "$bundle" -print -quit) ]]; then
    npm run build -w @notwik/mcp >&2
    rebuilt=1
  fi
}

docroot() {
  if [[ -n ${1:-} ]]; then realpath "$1"; return; fi
  if [[ -n ${NOTWIK_DOCROOT:-} ]]; then echo "$NOTWIK_DOCROOT"; return; fi
  local settings=${XDG_CONFIG_HOME:-$HOME/.config}/dev.notwik.app/settings.json
  [[ -f $settings ]] && node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(s.doc_root||s.docRoot||"")' "$settings" || true
}

healthy() { curl -fsS -m 2 "http://127.0.0.1:$port/health" >/dev/null 2>&1; }
running() { [[ -f $pidfile ]] && kill -0 "$(head -1 "$pidfile")" 2>/dev/null; }

stop_daemon() {
  if running; then
    kill "$(head -1 "$pidfile")"
    for _ in $(seq 20); do running || break; sleep 0.25; done
    echo "MCP daemon stopped."
  fi
  rm -f "$pidfile"
}

start_daemon() {
  local root
  root=$(docroot "${1:-}")
  [[ -n $root ]] || { echo "No DocRoot: pass one, set NOTWIK_DOCROOT, or open one in the GUI first." >&2; return 1; }
  if running && healthy; then
    [[ -z ${rebuilt:-} ]] && { echo "MCP daemon already running (DocRoot $(sed -n 2p "$pidfile"))."; return 0; }
    stop_daemon
  fi
  if healthy; then echo "Port $port is taken by another process." >&2; return 1; fi
  mkdir -p "$state"
  NOTWIK_MCP_PORT=$port nohup setsid node "$bundle" --http "$root" >>"$logfile" 2>&1 &
  printf '%s\n%s\n' $! "$root" >"$pidfile"
  for _ in $(seq 40); do healthy && break; sleep 0.25; done
  healthy || { echo "MCP daemon did not start, see $logfile" >&2; return 1; }
  echo "MCP daemon: http://127.0.0.1:$port/mcp  (DocRoot $root, log $logfile)"
  echo "Claude Code: claude mcp add --transport http notwik http://127.0.0.1:$port/mcp"
}

rebuilt=
case "${1:-gui}" in
  gui)
    prepare
    start_daemon || echo "Continuing without the MCP daemon." >&2
    export PATH="$HOME/.cargo/bin:$PATH"
    exec npm run tauri -- dev
    ;;
  start) prepare; start_daemon "${2:-}" ;;
  stop) stop_daemon ;;
  status)
    if running && healthy; then echo "running: http://127.0.0.1:$port/mcp  (pid $(head -1 "$pidfile"), DocRoot $(sed -n 2p "$pidfile"))"; else echo "not running"; exit 1; fi
    ;;
  serve)
    prepare
    root=$(docroot "${2:-}")
    [[ -n $root ]] || { echo "Usage: $0 serve <DocRoot>  (or set NOTWIK_DOCROOT)" >&2; exit 1; }
    exec env NOTWIK_MCP_PORT=$port node "$bundle" --http "$root"
    ;;
  mcp)
    prepare
    root=$(docroot "${2:-}")
    [[ -n $root ]] || { echo "Usage: $0 mcp <DocRoot>  (or set NOTWIK_DOCROOT)" >&2; exit 1; }
    exec node "$bundle" "$root"
    ;;
  *)
    echo "Usage: $0 [gui|start [DocRoot]|stop|status|serve [DocRoot]|mcp [DocRoot]]" >&2
    exit 1
    ;;
esac
