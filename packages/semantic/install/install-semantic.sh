#!/bin/sh
# Installs the optional semantic search of notwik (D62, T130): uv when missing, the notwik-semantic sidecar, its model.
# Usage: install-semantic.sh [source]
#   source = a folder with pyproject.toml or a pip-style requirement; default: packages/semantic when this script runs
#   from a repository checkout, else the master archive on GitHub.
# The last line of the output is NOTWIK_SEMANTIC_EXE=<path>; the app reads it and saves the path in its settings.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
source=${1:-}
if [ -z "$source" ]; then
  if [ -f "$here/../pyproject.toml" ]; then
    source=$(cd "$here/.." && pwd)
  else
    source="notwik-semantic @ https://github.com/Seesa-cz/notwik/archive/refs/heads/master.zip#subdirectory=packages/semantic"
  fi
fi

# An app started from the desktop may not have ~/.local/bin (where uv installs itself) on its PATH.
PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null 2>&1; then
  echo "Installing uv (https://astral.sh/uv)"
  command -v curl >/dev/null 2>&1 || { echo "curl is needed to install uv" >&2; exit 1; }
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi

echo "Installing notwik-semantic from $source"
uv tool install --force "$source"
exe="$(uv tool dir --bin)/notwik-semantic"
echo "Downloading the embedding model (about 120 MB the first time)"
"$exe" download
echo "NOTWIK_SEMANTIC_EXE=$exe"
