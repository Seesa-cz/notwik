# Building notwik

How to build notwik from source: the app binary for Linux and Windows, the `.deb` package, the NSIS installer and the portable zip. For running the app during development see `README.md`; for the code layout see `CODEBASE.md`.

Each platform is built on that platform: the Linux files on Linux, the Windows files on Windows. There is no cross-compilation.

## What gets built

| Output | Platform | Command | Contents |
|--------|----------|---------|----------|
| `notwik` / `notwik.exe` | Linux / Windows | `npm run tauri -- build --no-bundle` | The app with its frontend embedded |
| `notwik-mcp` / `notwik-mcp.exe` | Linux / Windows | `npm run build:sea -w @notwik/mcp` | The MCP server as one executable (Node runtime included, no Node needed to run it) |
| `notwik_<version>_amd64.deb` | Linux | `npm run release` | `/usr/bin/notwik`, `/usr/bin/notwik-mcp`, `/usr/lib/notwik/install-semantic.sh`, icons, desktop entry |
| `notwik_<version>_x64-setup.exe` | Windows | `npm run release` | NSIS installer for the current user (no admin rights): `notwik.exe`, `notwik-mcp.exe`, `install-semantic.ps1` |
| `notwik_<version>_x64_portable.zip` | Windows | `npm run release` | `notwik/` with `notwik.exe`, `notwik-mcp.exe`, `install-semantic.ps1` and an empty `notwik-data/` (portable mode) |

The semantic search service is not built into any of these. The app installs it on request (*Settings → Semantic search → Install semantic search…*). On Windows it needs the Microsoft Visual C++ Redistributable (x64) on the machine where the app runs (see *Troubleshooting*).

## Requirements of the installed app

These are needed where notwik runs, not where it is built.

| | Requirement | Where it comes from |
|---|---|---|
| Linux `.deb` | `libwebkit2gtk-4.1-0`, `libgtk-3-0` | `apt install ./<file>.deb` installs them |
| Windows | WebView2 Runtime | part of Windows 11 and current Windows 10; the NSIS installer installs it when missing |
| Semantic search, Windows | Microsoft Visual C++ Redistributable (x64) | install it first: `winget install Microsoft.VCRedist.2015+.x64`; without it `onnxruntime` fails to load (see *Troubleshooting*) |
| Semantic search, Linux | `curl` (only to fetch uv) | usually present |
| Semantic search, both | Internet access, about 120 MB for the model | the install script fetches uv, Python 3.13 (pinned, uv downloads it), the service and the model |

Nothing else is needed: no Node, no Python and no Rust on the target machine.

## Prerequisites

### Both platforms

- **Git**
- **Node.js 26** (`.nvmrc`; with nvm: `nvm install && nvm use`)
- **Rust 1.90 or newer**, stable toolchain, installed with [rustup](https://rustup.rs)
- An internet connection for the first build (npm packages, Rust crates; on Windows also the NSIS tools Tauri downloads)

### Linux (Debian / Ubuntu)

```bash
sudo apt install build-essential curl wget file libssl-dev libxdo-dev \
  libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev
```

### Windows

- **Microsoft C++ Build Tools** (Visual Studio Build Tools, workload *Desktop development with C++*), as the Rust `x86_64-pc-windows-msvc` toolchain needs.
- **WebView2 Runtime**: part of Windows 11 and current Windows 10. The NSIS installer checks for it and installs it when it is missing.
- **NSIS** does not need to be installed: Tauri downloads it on the first installer build.

## Get the source

```bash
git clone https://github.com/Seesa-cz/notwik.git
cd notwik
nvm use          # Node 26
npm ci           # exact versions from package-lock.json
```

Run `npm ci` again whenever `package-lock.json` changes. A missing tool such as `'esbuild' is not recognized` means stale `node_modules`.

## Build the binaries

### App binary

```bash
npm run tauri -- build --no-bundle            # release: target/release/notwik[.exe]
npm run tauri -- build --debug --no-bundle    # debug:   target/debug/notwik[.exe]
```

The paths are relative to `app/src-tauri/`, or to `$CARGO_TARGET_DIR` when it is set. Vite builds the frontend first and the frontend is embedded in the binary, so the binary starts no dev server and opens no port. A debug build keeps its settings in `notwik-dev` folders, a release build in `notwik` folders.

### MCP server

```bash
npm run build:sea -w @notwik/mcp              # packages/mcp/dist/notwik-mcp[.exe]
```

This builds a copy of the running `node` with the server bundled inside: about 160 MB on Linux and 110 MB on Windows. The app uses it when the file lies next to the app executable. Without it, a development checkout runs `node packages/mcp/dist/notwik-mcp.mjs`, built with `npm run build -w @notwik/mcp`.

## Build the installers

```bash
npm run release
```

`scripts/build-release.mjs` runs these steps:

1. Builds `notwik-mcp[.exe]` and copies it to `app/src-tauri/binaries/notwik-mcp-<target triple>[.exe]`, where Tauri expects a bundled executable.
2. Writes a packaging config for this build only: version (from `app/package.json`), the bundled executable, the install script as a resource, NSIS per-user mode. `tauri.conf.json` keeps bundling off, so an ordinary `cargo build` never needs the MCP executable.
3. Runs `tauri build --bundles deb` on Linux or `--bundles nsis` on Windows.
4. On Windows, also packs the portable zip.
5. Copies the results to `release/`, which git ignores.

Build times on a current machine: about 6 minutes on Linux and 9 minutes on Windows for a full build.

### Version

The version lives in `app/package.json`; `tauri.conf.json` reads it from there (`"version": "../package.json"`), and the app shows it in *About* and compares it with the latest GitHub release. `npm run bump X.Y.Z` rewrites every other copy (the workspace `package.json` files, `package-lock.json`, `Cargo.toml`, `Cargo.lock`), runs `npm run typecheck` and `npm test`, commits `Release vX.Y.Z` and tags `vX.Y.Z`; it does not push. `npm test` starts with `npm run bump -- --check`, which fails when a copy differs. `npm run release` takes the version from `app/package.json` and stops when HEAD carries a different `vX.Y.Z` tag.

```bash
npm run bump 0.2.0
git push --follow-tags     # before you hand the build out, see below
npm run release
```

A release build installs the semantic search service from the GitHub archive of **its own tag**. If the tag is not on GitHub, the install fails; it never takes another version. Push the tag before publishing the app. The Python packages are the ones of `packages/semantic/uv.lock`.

### Release checklist

1. Commit everything, including `uv.lock` and the docs; the working tree must be clean.
2. `npm run typecheck && npm test`, plus the other checks of the change.
3. Raise the version, then push the commit and the tag: `npm run bump X.Y.Z && git push --follow-tags`.
4. Build on each platform from that exact commit: `npm run release` on Linux and in the Windows checkout (`git pull` there first).
5. Install the files on a clean machine (see below) and try *Settings → Semantic search → Install semantic search…* there.
6. Hand the files from `release/` out.

The tag also selects the service source, so it must lie on a commit that already holds every fix to `packages/semantic`. Do not move a published tag; make a new one.

## WSL and a shared Windows drive

- **Linux build inside WSL:** keep the Rust output off `/mnt/c`, because it is slow and fails on file locks:
  ```bash
  CARGO_TARGET_DIR=$HOME/.cache/notwik-target npm run release
  ```
- **Windows build:** use a separate Windows checkout, not the WSL one. `node_modules` and `target/` contain platform-specific binaries and must not be shared. This repository's `run.cmd` uses such a clone in `%LOCALAPPDATA%\notwik-win`, which pulls from the WSL checkout. Commit first, then run `npm ci` and `npm run release` in the clone from a Windows terminal.

## Check the result

```bash
# Linux: package metadata and contents, without installing
dpkg-deb -I release/notwik_<version>_amd64.deb
dpkg-deb -c release/notwik_<version>_amd64.deb

# Any binary: which settings folders it would use, then exit
notwik --paths
```

| | Install | Uninstall |
|---|---|---|
| `.deb` | `sudo apt install ./release/notwik_<version>_amd64.deb` | `sudo apt remove notwik` |
| NSIS | run `notwik_<version>_x64-setup.exe` | *Settings → Apps → notwik* |
| Portable zip | unpack anywhere, run `notwik\notwik.exe` | delete the folder |

Uninstalling leaves the settings folders in place. `notwik --paths` shows them before you remove the app.

After installing, check on the target machine:

- `notwik --paths` names the release folders (`notwik`, not `notwik-dev`) and, for the portable zip, `notwik-data` next to the exe.
- The app starts, opens a DocRoot, edits and saves a note, searches.
- A `.md` file in the DocRoot opens rendered and read only; a category switched to *Semantic search disabled* writes `semantic_search: false` into its `.notwik.yaml`.
- With MCP switched on in *Settings*, the bundled `notwik-mcp` runs (`/usr/bin/notwik-mcp` on Linux, next to `notwik.exe` on Windows).
- *Settings → Semantic search → Install semantic search…* ends with a path to `notwik-semantic`. On a clean Windows, install the Visual C++ Redistributable first.
- When testing a Windows build again, unpack it into a new folder: an old `install-semantic.ps1` next to `notwik.exe` is used before any other copy.

## Troubleshooting

| Symptom | Cause / fix |
|---------|-------------|
| `'esbuild' is not recognized` / `Cannot find module` | Stale `node_modules`: run `npm ci` |
| `jsdom changed: the xhr-sync-worker lookup was not found` | A jsdom upgrade changed the line `packages/mcp/build-sea.mjs` replaces; adapt the plugin there |
| `webkit2gtk-4.1` not found while compiling on Linux | Install the Linux prerequisites above |
| `link.exe` not found on Windows | Install the C++ Build Tools above |
| Windows build fails with `EBUSY` / locked files | The build runs on a WSL-shared folder; use a Windows-local clone |
| Installed app: *Install semantic search* fails on the download | The tag is not on GitHub; push the tag |
| Installed app on Windows: *Install semantic search* ends with `DLL load failed while importing onnxruntime_pybind11_state` | The Microsoft Visual C++ Redistributable (x64) is missing: `winget install Microsoft.VCRedist.2015+.x64` or <https://aka.ms/vs/17/release/vc_redist.x64.exe>, then install again |
| `npm run release` prints `DEP0190` (child process with `shell: true`) | Harmless Node warning from `scripts/build-release.mjs` on Windows |
| `unzip` on Linux warns that the portable zip uses backslashes | `Compress-Archive` writes backslashes; Windows unpacks the zip correctly |
| Windows SmartScreen warns when the installer or `notwik.exe` is started | The files are not code-signed; choose *More info → Run anyway* |
