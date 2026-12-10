#!/bin/sh
# Installs the optional semantic search of notwik (D62, T130): uv when missing, the notwik-semantic sidecar, its model.
# Usage: install-semantic.sh [source]
#   source = a folder with pyproject.toml or a pip-style requirement; default: packages/semantic when this script runs
#   from a repository checkout, else the GitHub archive of tag $NOTWIK_SEMANTIC_REF (set by a release app), else master.
# The last line of the output is NOTWIK_SEMANTIC_EXE=<path>; the app reads it and saves the path in its settings.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
archive() { echo "notwik-semantic @ https://github.com/Seesa-cz/notwik/archive/refs/$1.zip#subdirectory=packages/semantic"; }
source=${1:-}
fallback=""
if [ -z "$source" ]; then
  if [ -f "$here/../pyproject.toml" ]; then
    source=$(cd "$here/.." && pwd)
  elif [ -n "${NOTWIK_SEMANTIC_REF:-}" ]; then
    source=$(archive "tags/$NOTWIK_SEMANTIC_REF")
    fallback=$(archive heads/master)
  else
    source=$(archive heads/master)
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
if ! uv tool install --force --python 3.13 "$source"; then
  [ -n "$fallback" ] || exit 1
  echo "Tag ${NOTWIK_SEMANTIC_REF} not available, installing from master"
  uv tool install --force --python 3.13 "$fallback"
fi
exe="$(uv tool dir --bin)/notwik-semantic"
echo "Downloading the embedding model (about 120 MB the first time)"
"$exe" download
echo "NOTWIK_SEMANTIC_EXE=$exe"
