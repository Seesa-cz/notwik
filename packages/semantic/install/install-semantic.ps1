# Installs the optional semantic search of notwik (D62, T130): uv when missing, the notwik-semantic sidecar, its model.
# Usage: install-semantic.ps1 [-Source <folder or requirement>]
#   default source: packages/semantic when this script runs from a repository checkout, else the GitHub archive of
#   tag $env:NOTWIK_SEMANTIC_REF (set by a release app), else master.
# The last line of the output is NOTWIK_SEMANTIC_EXE=<path>; the app reads it and saves the path in its settings.
param([string]$Source = '')
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
function Get-Archive([string]$Ref) { "notwik-semantic @ https://github.com/Seesa-cz/notwik/archive/refs/$Ref.zip#subdirectory=packages/semantic" }
$Fallback = ''
if (-not $Source) {
  if (Test-Path (Join-Path $here '..\pyproject.toml')) {
    $Source = (Resolve-Path (Join-Path $here '..')).Path
  } elseif ($env:NOTWIK_SEMANTIC_REF) {
    $Source = Get-Archive "tags/$($env:NOTWIK_SEMANTIC_REF)"
    $Fallback = Get-Archive 'heads/master'
  } else {
    $Source = Get-Archive 'heads/master'
  }
}

# uv installs itself into %USERPROFILE%\.local\bin, which an already running app does not have on its PATH.
$env:Path = (Join-Path $env:USERPROFILE '.local\bin') + ';' + $env:Path
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
  Write-Output 'Installing uv (https://astral.sh/uv)'
  Invoke-RestMethod https://astral.sh/uv/install.ps1 | Invoke-Expression
}

Write-Output "Installing notwik-semantic from $Source"
uv tool install --force --python 3.13 $Source
if ($LASTEXITCODE -ne 0) {
  if (-not $Fallback) { exit $LASTEXITCODE }
  Write-Output "Tag $($env:NOTWIK_SEMANTIC_REF) not available, installing from master"
  uv tool install --force --python 3.13 $Fallback
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
$exe = Join-Path (uv tool dir --bin) 'notwik-semantic.exe'
Write-Output 'Downloading the embedding model (about 120 MB the first time)'
& $exe download
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Output "NOTWIK_SEMANTIC_EXE=$exe"
