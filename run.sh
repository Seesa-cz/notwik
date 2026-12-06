#!/usr/bin/env bash
# Linux launcher. Usage:
#   ./run.sh              build the MCP bundle and start the GUI (tauri dev)
#   ./run.sh mcp [DocRoot]  run the headless MCP server on stdio (DocRoot or $NOTWIK_DOCROOT)
set -euo pipefail
cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

# Reinstall packages only when they are missing or the lock file is newer than the install.
if [[ ! -d node_modules || package-lock.json -nt node_modules/.package-lock.json ]]; then
  # stdout must stay clean in mcp mode (it carries the protocol).
  npm ci >&2
fi

# The bundle is rebuilt only when a source of core or mcp is newer than it.
bundle=packages/mcp/dist/notwik-mcp.mjs
if [[ ! -f $bundle || -n $(find packages/core/src packages/mcp/src -type f -newer "$bundle" -print -quit) ]]; then
  npm run build -w @notwik/mcp >&2
fi

case "${1:-gui}" in
  mcp)
    [[ -n ${2:-${NOTWIK_DOCROOT:-}} ]] || { echo "Usage: $0 mcp <DocRoot>  (or set NOTWIK_DOCROOT)" >&2; exit 1; }
    exec node "$bundle" "${2:-$NOTWIK_DOCROOT}"
    ;;
  gui)
    echo "MCP server: node $PWD/$bundle <DocRoot>   (or: $PWD/run.sh mcp <DocRoot>)"
    export PATH="$HOME/.cargo/bin:$PATH"
    exec npm run tauri -- dev
    ;;
  *)
    echo "Usage: $0 [gui|mcp [DocRoot]]" >&2
    exit 1
    ;;
esac
