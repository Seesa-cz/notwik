#!/bin/sh
# Installs the optional semantic search of notwik (D62, T130): uv when missing, the notwik-semantic sidecar, its model.
# Usage: install-semantic.sh [source]
#   source = a folder with pyproject.toml and uv.lock; default: packages/semantic when this script runs from a repository
#   checkout, else the GitHub archive of tag $NOTWIK_SEMANTIC_REF (set by a release app).
# The packages are the ones of uv.lock, checked by their hashes; a tag that is missing is an error (T201).
# The last line of the output is NOTWIK_SEMANTIC_EXE=<path>; the app reads it and saves the path in its settings.
set -eu
# The installer of this uv version and its sha256; it checks the program it downloads by itself. Change both together.
UV_VERSION=0.14.0
UV_INSTALLER_SHA256=1cf969be5fcc047c827961e3d01261692caa370a456a3c422cdb1e8baed247f3

here=$(cd "$(dirname "$0")" && pwd)
base="${XDG_DATA_HOME:-$HOME/.local/share}/notwik-semantic"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fetch() {
  command -v curl >/dev/null 2>&1 || { echo "curl is needed to download $1" >&2; exit 1; }
  curl -LsSf -o "$2" "$1" || { echo "Cannot download $1" >&2; exit 1; }
}

source=${1:-}
if [ -z "$source" ]; then
  if [ -f "$here/../pyproject.toml" ]; then
    source=$(cd "$here/.." && pwd)
  elif [ -n "${NOTWIK_SEMANTIC_REF:-}" ]; then
    echo "Downloading notwik-semantic $NOTWIK_SEMANTIC_REF"
    fetch "https://github.com/Seesa-cz/notwik/archive/refs/tags/$NOTWIK_SEMANTIC_REF.tar.gz" "$tmp/source.tar.gz"
    mkdir "$tmp/source"
    tar xzf "$tmp/source.tar.gz" -C "$tmp/source" --strip-components=1
    source="$tmp/source/packages/semantic"
  else
    echo "Name the source folder, or the release tag in NOTWIK_SEMANTIC_REF" >&2
    exit 1
  fi
fi

# An app started from the desktop may not have ~/.local/bin on its PATH; a uv of the user comes before the one of this script.
PATH="$PATH:$HOME/.local/bin:$base/uv"
if ! command -v uv >/dev/null 2>&1; then
  echo "Installing uv $UV_VERSION"
  fetch "https://astral.sh/uv/$UV_VERSION/install.sh" "$tmp/uv-installer.sh"
  echo "$UV_INSTALLER_SHA256  $tmp/uv-installer.sh" | sha256sum -c - >/dev/null || { echo "The uv installer differs from the expected one" >&2; exit 1; }
  UV_UNMANAGED_INSTALL="$base/uv" sh "$tmp/uv-installer.sh"
fi

echo "Installing notwik-semantic from $source"
UV_PROJECT_ENVIRONMENT="$base/venv" uv sync --project "$source" --python 3.13 --frozen --no-dev --no-editable
exe="$base/venv/bin/notwik-semantic"
echo "Downloading the embedding model (about 120 MB the first time)"
"$exe" download
echo "NOTWIK_SEMANTIC_EXE=$exe"
