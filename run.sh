#!/usr/bin/env bash
# Linux launcher: prepares the packages and starts the GUI (tauri dev). The app starts the optional services
# (semantic search, MCP server) itself when they are enabled in its Settings (D51).
set -euo pipefail
cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

# Reinstall packages only when they are missing or the lock file is newer than the install.
if [[ ! -d node_modules || package-lock.json -nt node_modules/.package-lock.json ]]; then
  npm ci
fi

# The MCP server the app runs is this bundle; it is rebuilt only when a source of core or mcp is newer than it.
bundle=packages/mcp/dist/notwik-mcp.mjs
if [[ ! -f $bundle || -n $(find packages/core/src packages/mcp/src -type f -newer "$bundle" -print -quit) ]]; then
  npm run build -w @notwik/mcp
fi

# The semantic service runs from its own virtual environment: `cd packages/semantic && uv sync` once.
[[ -x packages/semantic/.venv/bin/notwik-semantic ]] || echo "Note: semantic search needs 'uv sync' in packages/semantic first." >&2

export PATH="$HOME/.cargo/bin:$PATH"
exec npm run tauri -- dev
