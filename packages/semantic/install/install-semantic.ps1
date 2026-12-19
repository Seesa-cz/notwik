# Installs the optional semantic search of notwik (D62, T130): uv when missing, the notwik-semantic sidecar, its model.
# Usage: install-semantic.ps1 [-Source <folder with pyproject.toml and uv.lock>]
#   default source: packages/semantic when this script runs from a repository checkout, else the GitHub archive of
#   tag $env:NOTWIK_SEMANTIC_REF (set by a release app).
# The packages are the ones of uv.lock, checked by their hashes; a tag that is missing is an error (T201).
# The last line of the output is NOTWIK_SEMANTIC_EXE=<path>; the app reads it and saves the path in its settings.
param([string]$Source = '')
$ErrorActionPreference = 'Stop'
# The progress bar of Windows PowerShell slows downloads down many times.
$ProgressPreference = 'SilentlyContinue'
# The installer of this uv version and its sha256. Change both together.
$UvVersion = '0.14.0'
$UvInstallerSha256 = 'e4ab7a4097f3b735d0b4bf472ef1887a25a383c5b244d966f090ac35530b1535'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$base = Join-Path $env:LOCALAPPDATA 'notwik-semantic'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ([IO.Path]::GetRandomFileName())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  if (-not $Source) {
    if (Test-Path (Join-Path $here '..\pyproject.toml')) {
      $Source = (Resolve-Path (Join-Path $here '..')).Path
    } elseif ($env:NOTWIK_SEMANTIC_REF) {
      Write-Output "Downloading notwik-semantic $($env:NOTWIK_SEMANTIC_REF)"
      $zip = Join-Path $tmp 'source.zip'
      Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/Seesa-cz/notwik/archive/refs/tags/$($env:NOTWIK_SEMANTIC_REF).zip" -OutFile $zip
      Expand-Archive -Path $zip -DestinationPath (Join-Path $tmp 'source')
      $Source = Join-Path (Get-ChildItem -Directory (Join-Path $tmp 'source') | Select-Object -First 1).FullName 'packages\semantic'
    } else {
      throw 'Name the source folder, or the release tag in NOTWIK_SEMANTIC_REF'
    }
  }

  # An already running app may not have %USERPROFILE%\.local\bin on its PATH; a uv of the user comes before the one of this script.
  $env:Path = $env:Path + ';' + (Join-Path $env:USERPROFILE '.local\bin') + ';' + (Join-Path $base 'uv')
  if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    Write-Output "Installing uv $UvVersion"
    $installer = Join-Path $tmp 'uv-installer.ps1'
    Invoke-WebRequest -UseBasicParsing -Uri "https://astral.sh/uv/$UvVersion/install.ps1" -OutFile $installer
    if ((Get-FileHash -Algorithm SHA256 $installer).Hash -ne $UvInstallerSha256) { throw 'The uv installer differs from the expected one' }
    $env:UV_UNMANAGED_INSTALL = Join-Path $base 'uv'
    powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $installer
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  Write-Output "Installing notwik-semantic from $Source"
  $env:UV_PROJECT_ENVIRONMENT = Join-Path $base 'venv'
  uv sync --project $Source --python 3.13 --frozen --no-dev --no-editable
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  $exe = Join-Path $base 'venv\Scripts\notwik-semantic.exe'
  Write-Output 'Downloading the embedding model (about 120 MB the first time)'
  & $exe download
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  Write-Output "NOTWIK_SEMANTIC_EXE=$exe"
} finally {
  Remove-Item -Recurse -Force $tmp
}
