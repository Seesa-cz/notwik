# CODEBASE — notwik

## Repository Structure

```
notwik/
├── README.md                         # Project goals, note format, install, config locations, MCP setup, dev setup
├── AGENTS.md                         # Ready-to-use agent instructions template for using the knowledge base & dev_* history over MCP
├── BUILD.md                          # Building from source: binaries, MCP executable, deb / NSIS / portable zip, WSL notes
├── CODEBASE.md                       # This map
├── .gitignore                        # Ignore rules (dev history files, node_modules, dist/, dist-web/, Tauri build, binaries/, release/, test output)
├── .dockerignore                     # Build context of deploy/*.Dockerfile (repo root): no node_modules, builds, Tauri, .git
├── docs/
│   ├── notwik-zadani.html            # Project design document: requirements and desktop GUI layout (Czech)
│   └── audit_2026-11-29.html         # Code audit: security, duplicates, efficiency, comments; recommended fixes (Czech)
├── .nvmrc                            # Node 26 LTS for WSL/nvm
├── run.sh                            # Linux: npm ci when needed, rebuild the MCP bundle when stale, then tauri dev (the app starts the services, D51)
├── run.cmd                           # Windows: reset the %LOCALAPPDATA%\notwik-win clone to origin, npm ci and MCP bundle build when needed, tauri dev
├── package.json                      # npm workspaces root (packages/core, packages/mcp, packages/web, app); typecheck/test (starts with the version check)/build/tauri/test:e2e/import:obsidian/release/bump scripts
├── scripts/
│   ├── build-release.mjs             # Release build: deb (Linux), NSIS installer + portable zip (Windows) with the MCP executable and install script (T131)
│   ├── bump-version.mjs              # npm run bump X.Y.Z: version from app/package.json into every copy, checks, commit, tag (T172); --check
│   └── obsidian-to-notwik.mjs        # Obsidian vault folders → notwik DocRoot (.md → .html, frontmatter → head meta, .mimir.yaml usage → .notwik.yaml description)
├── packages/
│   └── core/                         # @notwik/core — reusable TS module, no Tauri imports (D1)
│       ├── package.json              # Source exports (src/index.ts), vitest + jsdom
│       ├── tsconfig.json             # Strict TS, noEmit
│       ├── vitest.config.ts          # jsdom environment, test/**/*.test.ts
│       ├── src/
│       │   ├── index.ts              # Public API re-exports
│       │   ├── note.ts               # Byte-exact split of note file into head prefix / body / suffix
│       │   ├── note-format.ts        # NoteFormat interface (properties, text, links, new document) and its HTML implementation
│       │   ├── markdown.ts           # Read-only Markdown format: YAML frontmatter + body rendered with marked
│       │   ├── sanitize.ts           # DOMPurify config (spec T2 §6)
│       │   ├── normalize.ts          # Canonical DOM form + line diff for loss detection
│       │   ├── meta.ts               # <title>, tags and property <meta> read+write in head, new note skeleton
│       │   ├── paths.ts              # DocRoot-relative paths, OneDrive/Windows name rules, unique names, assets dir
│       │   ├── storage.ts            # Storage interface (list/read/write/mkdir/rename/remove/watch), WriteConflictError, updateText
│       │   ├── tree.ts               # Folder/note tree from a flat listing (.html notes, read-only .md notes)
│       │   ├── doc-root-ops.ts       # Create/rename/move notes and folders with validation
│       │   ├── session.ts            # Open note state: dirty, tags, save, external changes, conflicts and conflict snapshots
│       │   ├── content-diff.ts       # Side-by-side rendered content, formatting and property diff for external-edit conflicts (T127)
│       │   ├── remote.ts             # Block / restore remote resource URLs
│       │   ├── assets.ts             # '<note>.assets' images and their editor URLs
│       │   ├── note-index.ts         # Index of all notes: links, backlinks, orphans, search data, cache
│       │   ├── folder-meta.ts        # Category settings in the hidden YAML file `.notwik.yaml`: description, semantic_search
│       │   ├── trash.ts              # DocRoot trash `.notwik-trash/<stamp>/<path>` (T149, T150): moveToTrash (with manifest), listTrash, restoreFromTrash, purgeTrash, withoutTrash
│       │   ├── theme-file.ts         # Theme file format: parse `key = #color` lines with warnings, write a template
│       │   ├── palette.ts            # Palette names, block aliases and the Light palette values (source of the Light theme keys, D43)
│       │   ├── devlog.ts             # project dev history as HTML notes (TASK, PROGRESS, DECISIONS): parse and edit on the DOM (D55)
│       │   ├── chunks.ts             # chunkBody: note body → chunks for semantic search (h1–h3 sections, 1200 chars)
│       │   ├── semantic.ts           # SemanticIndex interface, NullSemanticIndex, HttpSemanticIndex (sidecar client)
│       │   ├── semantic-sync.ts      # SemanticSync: full sync with stale-only upload, single note upsert/remove
│       │   ├── html-profile.ts       # checkHtmlProfile: sanitize + colors to classes + warnings against the HTML profile
│       │   ├── color-classes.ts      # Inline colors of HTML → palette classes (OKLCH nearest name), drops body colors
│       │   ├── code-highlight.ts     # Syntax tokenizer and language registry for code blocks (Cisco IOS, PowerShell, CMD, Bash, Python, Perl, …)
│       │   ├── html-scan.ts          # Linear-time lookup of tags, tag ends and closing marks in raw HTML (T190)
│       │   ├── html-text.ts          # scanHtml: DOM-free text and tag events for bodyText and chunkBody
│       │   ├── search.ts             # Fulltext and tag search, note picker search
│       │   └── links.ts              # Anchors and image refs in raw HTML, relative hrefs, rewrite on move
│       └── test/
│           ├── fixtures/             # sample-note.html (all content types), paste-fragment.html (malicious paste)
│           ├── note.test.ts          # split/join round-trip
│           ├── meta.test.ts          # title/tags edits change only their element
│           ├── paths.test.ts         # path normalization, name validation, file names from titles
│           ├── sanitize.test.ts      # active content removed, foreign HTML/SVG kept
│           ├── normalize.test.ts     # canonicalization and diff
│           ├── chunks.test.ts        # sections, paragraphs, long text splitting
│           ├── semantic.test.ts      # SemanticSync with a fake service, HTTP client errors, null index
│           ├── html-profile.test.ts  # profile validation, autofix and warnings
│           ├── note-format.test.ts   # htmlFormat read/new document, formatFor
│           ├── markdown.test.ts      # Markdown format: frontmatter, links, chunks, tree/index/sync, read-only session
│           ├── color-classes.test.ts # color parsing, nearest palette name, normalization rules
│           ├── code-highlight.test.ts# language aliases and syntax tokenization across all grammars
│           ├── doc-root-ops.test.ts  # tree and create/rename/move
│           ├── folder-meta.test.ts   # folder settings read/write, kept keys, damaged files, excluded folders
│           ├── trash.test.ts         # trash: one item per deletion, manifest or guessed path, free name on restore, purge
│           ├── session.test.ts       # save, tags, external change, conflict resolution
│           ├── content-diff.test.ts  # rendered text, inline/block formatting, table, code and property diffs (T127)
│           ├── remote.test.ts        # remote URL blocking and lossless restore
│           ├── links.test.ts         # href resolving, rewriting, index
│           ├── html-scan.test.ts     # tag ends, crafted HTML scanned in linear time
│           ├── search.test.ts        # body text, ranking, tag filter, index cache
│           ├── assets.test.ts        # assets: names, move/remove with note, orphans, URL localizing
│           └── memory-storage.ts     # In-memory Storage for tests
├── packages/mcp/                     # @notwik/mcp — headless MCP server (HTTP daemon or stdio) over a DocRoot folder (D44, D49)
│   ├── package.json                  # MCP SDK, zod, jsdom; build = esbuild → dist/notwik-mcp.mjs (jsdom external); build:sea → dist/notwik-mcp[.exe] (jsdom inside)
│   ├── build-sea.mjs                 # Single executable (Node SEA): CommonJS bundle with jsdom inside (sync-XHR worker lookup stubbed), node --build-sea (T130)
│   ├── tsconfig.json                 # Strict TS, noEmit
│   ├── src/
│   │   ├── dom.ts                    # jsdom globals (document, DOMParser, …) for the core outside a browser
│   │   ├── node-storage.ts           # NodeStorage: Storage over a local folder (atomic writes, refused over a newer version; containment check incl. symbolic links: resolveInside; recursive fs.watch)
│   │   ├── tools.ts                  # NotwikTools: list, read, search, links, create, write, setProperties, status as plain functions; start() = background index + semantic sync on DocRoot changes
│   │   ├── register.ts               # buildServer(tools, usage, readOnly): registers the notwik_* tools on an McpServer, only the reading ones when readOnly; every call goes to the usage log
│   │   ├── usage-log.ts              # UsageLog: JSONL usage log (ts, machine, client, tool, args, answer, hits), rotating (D52)
│   │   ├── http.ts                   # Streamable-HTTP daemon on 127.0.0.1:7732 /mcp (stateless, loopback Host check, optional Bearer token), /health
│   │   └── server.ts                 # Entry: args/env, semantic client, `--http` daemon or stdio transport (async main, no top-level await)
│   └── test/                         # tools*.test.ts over a temp folder, usage-log.test.ts; server.test.ts: the bundled server over stdio and HTTP with the SDK clients
├── packages/web/                     # @notwik/web — web version server behind netdock-portal (T126, D70)
│   ├── package.json                  # esbuild → dist/notwik-web.mjs (jsdom external); uses @notwik/mcp sources (exports ./*)
│   ├── src/
│   │   ├── server.ts                 # Entry: env (NOTWIK_DOCROOT, NOTWIK_DATA, NOTWIK_APP_DIR, NOTWIK_PORT, NOTWIK_SEMANTIC_URL/TOKEN_FILE, NOTWIK_HEADER_THEME, NOTWIK_DEV_USER), NotwikTools + HTTP server
│   │   ├── app.ts                    # createWebServer: app files, /api/invoke/<cmd>, /api/events (SSE), /docroot/* (images only), CSP, /api/me, /api/tokens, /api/semantic/* proxy, /mcp (Bearer)
│   │   ├── commands.ts               # The app's Tauri commands for the web: shared DocRoot, per-user settings, trash, themes, index cache
│   │   ├── tokens.ts                 # TokenStore: MCP access tokens per user (sha256, expiry 30/90/365 days or none, read-only scope, last use)
│   │   └── user-settings.ts          # UserSettingsStore: <data>/users/<user>.json
│   └── test/web.test.ts              # HTTP server over a temp DocRoot: identity, images-only DocRoot, CSP, aborted downloads, commands, trash, CSRF header, tokens + MCP, SSE
├── deploy/                           # Docker deployment of the web version (netdock)
│   ├── docker-compose.yml            # project notwik: web (alias notwik-web, no published port) + semantic; volumes docroot, appdata, semantic
│   ├── runtime/                      # package.json + lock file of what the web server loads at run time (jsdom); versions as in the root package-lock.json
│   ├── web.Dockerfile                # node:26: npm ci, build:web + @notwik/web bundle; runtime with jsdom only, user node
│   └── semantic.Dockerfile           # python:3.13-slim: uv sync --frozen of packages/semantic, model baked in, serve --host 0.0.0.0
├── packages/semantic/                # notwik-semantic — optional Python sidecar for semantic search (D44, spec T88)
│   ├── pyproject.toml                # fastembed, sqlite-vec, starlette, uvicorn; script notwik-semantic; uv.lock
│   ├── src/notwik_semantic/
│   │   ├── store.py                  # VectorStore vendored from Mimir: sqlite-vec + FTS5 + RRF, embedding cache
│   │   ├── service.py                # Service: sync, upsert, remove, search (tags/folder filter, one hit per note)
│   │   ├── app.py                    # Starlette app: /health, /v1/sync|upsert|remove|search, bearer token, 503 while the model loads
│   │   └── __main__.py               # CLI `serve --data --port --host --model`, `download --model`; token file; model warm-up in a thread
│   ├── install/install-semantic.sh   # Linux: uv if missing (pinned version and checksum), `uv sync --frozen` by uv.lock into `~/.local/share/notwik-semantic/venv` (repo folder or GitHub archive of the release tag), model download; last line NOTWIK_SEMANTIC_EXE=<path>
│   ├── install/install-semantic.ps1  # Windows: the same in PowerShell, into `%LOCALAPPDATA%\notwik-semantic\venv`
│   └── tests/test_service.py         # pytest with a fake embedder (no model download)
└── app/                              # @notwik/app — Tauri 2 desktop app
    ├── package.json                  # Vite, Svelte 5, HugeRTE, Tauri CLI/API + dialog and opener plugins
    ├── tsconfig.json                 # Strict TS, noEmit
    ├── vite.config.ts                # Svelte plugin; ES2022 build target (top-level await); `--mode web` → web.html into dist-web/
    ├── index.html                    # App page: mount point
    ├── web.html                      # Web version page: entry src/web/main.ts
    ├── public/                       # Copied as-is into dist/ and dist-web/: favicon.svg, favicon.ico (from src-tauri/icons)
    ├── playwright.config.ts          # Editor and app UI tests in Chromium and WebKit (dev server :5181)
    ├── e2e/
    │   ├── harness.html, harness.ts  # Editor without Tauri, exposed on window
    │   ├── editor.spec.ts            # Editor round-trip, checklist, links, images, remote blocking
    │   ├── app.html, app-harness.ts  # Whole app over an in-memory fake Tauri backend (mockIPC); seed via window.notwikSeed
    │   ├── app.spec.ts               # App UI: tree, open/edit/save, autosave, create/rename/delete, search, watcher, tabs, settings, conflict diff
    │   └── web.spec.ts               # Real web build + @notwik/web server over HTTP: portal header, MCP tokens, C2 index, Trash dialog, semantic GUI, SSE conflict diff (T186)
    ├── src/
    │   ├── main.ts                   # Entry: mount App, or run the self-test when NOTWIK_SELFTEST is set
    │   ├── App.svelte                # Main window: wires the window modules; note bar, banners, dialogs, window keys, startup
    │   ├── app-state.svelte.ts       # AppState: reactive window state, sync, tree selection, scroll lock
    │   ├── dialogs.svelte.ts         # Dialogs: open dialogs and context menu, promises with the answer
    │   ├── semantic.ts               # Semantic: switch, connection from the app, status, debounced sync (retries while the service starts), "by meaning" search
    │   ├── update-check.ts           # Update check at startup (T169): latest GitHub release vs the app version
    │   ├── services.ts               # ServiceControl: MCP settings (incl. usage log), state of both services, app folders; openAppFolder
    │   ├── doc-root.ts               # DocRoot: open/choose the DocRoot, listing and index refresh, watcher events
    │   ├── trash-actions.ts          # TrashActions for the Trash dialog: list / restore / purge the DocRoot trash through the open storage
    │   ├── editors.ts                # Editors: HugeRTE mounting and shortcuts, note links, images, showNote
    │   ├── file-ops.ts               # FileOps: create, rename, move, delete, copy/paste entries; labels
    │   ├── menus.ts                  # Menus: context menus of tree, note bar path, tabs and the App menu
    │   ├── queue.ts                  # Queue: the one queue of file operations and watcher handling (D16)
    │   ├── saving.ts                 # Saving: autosave, unsaved dialogs, Save, conflict actions, property edits
    │   ├── tab.ts                    # One open tab: editor, note session, autosave timer
    │   ├── tabs.ts                   # Tabs: open/activate/close/reorder tabs, side by side, remembered tabs
    │   ├── selftest.ts               # Editor round-trip self-test
    │   ├── selftest-storage.ts       # Storage self-test run inside the native webview
    │   ├── editor/
    │   │   ├── hugerte-setup.ts      # HugeRTE config keeping arbitrary HTML and SVG (D9) + selectTextIn
    │   │   ├── hugerte-plugins.ts    # HugeRTE DOM model, silver theme, icons and plugins loaded after `hugerte` core
    │   │   ├── skin.ts               # HugeRTE UI skin as a <style>, light or dark
    │   │   ├── content-theme.ts      # Theme CSS inside the editor iframe: canvas, text, links, palette classes nw-*
    │   │   ├── lang-cs.ts            # Czech texts of the HugeRTE interface (own translation, keys = English texts)
    │   │   ├── palette-colors.ts     # Toolbar text/highlight colors limited to the palette, stored as nw-* classes
    │   │   ├── clipboard-colors.ts   # Copy/cut: palette classes → inline hex (Light variant) in the text/html flavour
    │   │   ├── checklist.ts          # Checklist button, Enter continuation, saved checked state
    │   │   ├── code-blocks.ts        # Code block split button, in-place Enter/Tab/paste editing, CSS.highlights, floating language/copy bar
    │   │   ├── note-editor.ts        # EditorPort with remote-content blocking; sanitizes the source code dialog
    │   │   ├── links.ts              # Insert-link button, Ctrl+click / Alt+Enter following
    │   │   ├── placeholder.ts        # Box shown for blocked remote images, click loads
    │   │   ├── images.ts             # Paste/drop of image files
    │   │   └── scroll-lock.ts        # Locked scrolling of the two shown notes
    │   ├── theme.ts                  # UI color variables --nw-* with default values, applied to :root
    │   ├── theme-files.ts            # Load, choose and reload theme files; startup theme
    │   ├── i18n/
    │   │   ├── cs.ts                 # Czech UI strings; its type `Strings` is the shape every language must have
    │   │   ├── en.ts                 # English UI strings (typed `Strings`: typecheck reports a missing key)
    │   │   └── index.ts              # `t` (live binding), `setLanguage`, `language`, `dateLocale`, `errorText`
    │   ├── ui/
    │   │   ├── Navigation.svelte # Left panel: App menu, toggle, resize and collapse
    │   │   ├── Tree.svelte           # Recursive tree with drag & drop
    │   │   ├── TreePanel.svelte      # Tree container: selection, keys, menu, drag & drop state and label
    │   │   ├── TabBar.svelte         # Tabs of the open notes
    │   │   ├── PropertiesPanel.svelte  # Collapsible note properties: author, status, tags, dates
    │   │   ├── TagDialog.svelte  # Tag filter: narrow, sort, check in columns, apply
    │   │   ├── TagBar.svelte         # Tag chips and input (inside PropertiesPanel)
    │   │   ├── ContextMenu.svelte    # Menu at the pointer (tree, tabs)
    │   │   ├── PickerDialog.svelte   # Pick one item by typing and arrows: target folder for "move to", note for a link
    │   │   ├── SettingsDialog.svelte # Settings: saving, language, theme, semantic search (program path, install), MCP, index rebuild, locations
    │   │   ├── TrashDialog.svelte    # Trash window opened from the App menu (T153), wraps TrashSection
    │   │   ├── AboutDialog.svelte    # About window from the App menu (T168): icon, version, repository link
    │   │   ├── TrashSection.svelte   # Content of the Trash dialog: size, items (path, time, size), checkboxes with Shift range, restore, delete selected, empty (inline confirm)
    │   │   ├── UnsavedDialog.svelte  # Save / don't save / cancel
│   │   ├── ConflictDiffDialog.svelte # Side-by-side rendered content & formatting diff on external-edit conflicts (T127)
    │   │   ├── SearchPanel.svelte    # Search box, tag filter or indexing progress, results
    │   │   ├── LinksPanel.svelte     # Backlinks, broken links, unused attachments
    │   │   ├── Dialog.svelte         # Prompt / confirmation modal
    │   │   ├── EditorArea.svelte     # Editor frames, side by side divider, shared toolbar CSS
    │   │   └── types.ts              # Types shared by UI components and window modules (plain TS for tsc)
    │   └── storage/
    │       └── local-fs.ts           # LocalFsStorage: Storage over doc_root_* Tauri commands + doc-root-change events
    └── src-tauri/
        ├── Cargo.toml                # Crate notwik (lib notwik_lib)
        ├── tauri.conf.json           # productName notwik, version `../package.json`, devUrl :5180, frontendDist ../dist, bundling off (npm run release turns it on), main window create:false, native drag-drop disabled (HTML5 DnD), CSP
        ├── capabilities/default.json # Core defaults, window destroy, folder dialog, opener (http/https/mailto)
        ├── icons/                    # App icons generated by `npx tauri icon` from icon.svg (source, monogram n)
        ├── binaries/                 # (ignored) notwik-mcp-<target triple>[.exe] copied by npm run release for externalBin
        └── src/
            ├── main.rs               # Binary entry
            ├── lib.rs                # Plugin and command registration; self-test commands
            ├── paths.rs              # App folders: --config, NOTWIK_CONFIG_DIR, notwik-data next to the exe, OS folders (D62, D63); --paths; take-over from dev.notwik.app
            ├── settings.rs           # Last DocRoot, default author, open tabs, autosave, navigation panel, tag order, theme, semantic and MCP switches in the app config dir
            ├── services.rs           # Child processes of the optional services (sidecar, MCP server): start/stop/restart from the settings, token, logs, status (D51)
            ├── semantic_install.rs   # Runs install-semantic.sh/.ps1 in the background, saves the reported program path (T130)
            ├── themes.rs             # List, read and install theme files in the app config dir (themes/*.txt)
            ├── index_cache.rs        # Search index cache in the app cache dir
            ├── dropped.rs            # Reads a dropped image file (images only)
            └── doc_root.rs           # doc_root_* commands and 'docroot:' image scheme: containment, atomic write, watcher; tests
```

## Entry Points

| Command (repo root) | Purpose |
|---------------------|---------|
| `nvm use` | Switch to Node 26 LTS from `.nvmrc` (engines: node >=26) |
| `npm install` | Install all workspaces |
| `npm run typecheck` | `tsc` in every workspace, `svelte-check` in app (TypeScript 6) |
| `npm test` | vitest in packages/core and packages/mcp |
| `cd app/src-tauri && cargo test` | Rust unit tests (DocRoot containment and file ops, settings, app folders, services, semantic install) |
| `npm run test:e2e` | Playwright editor and app UI tests (`-- --project=chromium`; WebKit needs system libraries) |
| `npm run build:web -w @notwik/app && npm run build -w @notwik/web` | Web version: app into `app/dist-web/`, server into `packages/web/dist/notwik-web.mjs` |
| `NOTWIK_DOCROOT=<dir> NOTWIK_DATA=<dir> NOTWIK_DEV_USER=<name> node packages/web/dist/notwik-web.mjs` | Web version locally on :8080 without the portal (`NOTWIK_DEV_USER` stands in for Remote-User) |
| `docker compose -f deploy/docker-compose.yml up -d --build` | Web version + semantic sidecar in Docker (behind netdock-portal, see README) |
| `node packages/mcp/dist/notwik-mcp.mjs [--http] <DocRoot>` | MCP server as the app runs it (`--http`, 127.0.0.1:`$NOTWIK_MCP_PORT`, writes limited to `$NOTWIK_WRITE_DIR`, usage log in `$NOTWIK_USAGE_LOG`, HTTP clients need the token in `$NOTWIK_MCP_TOKEN_FILE` when set), or stdio; `claude mcp add --transport http notwik http://127.0.0.1:<port>/mcp` with the app running; build first with `npm run build -w @notwik/mcp`; needs `npm ci` (jsdom is external) |
| `npm run release` | `scripts/build-release.mjs`: SEA → `app/src-tauri/binaries/notwik-mcp-<triple>`, generated `--config` (version from `app/package.json`, error when HEAD has another `vX.Y.Z` tag, externalBin, install script as resource, NSIS currentUser), `tauri build --bundles deb|nsis`; Windows also `notwik_<ver>_x64_portable.zip` (exe, notwik-mcp.exe, install script, `notwik-data/`); results in `release/` |
| `npm run build:sea -w @notwik/mcp` | `packages/mcp/dist/notwik-mcp[.exe]`: the MCP server as one executable without Node (~160 MB); the app runs it when it lies next to the app's executable |
| `packages/semantic/install/install-semantic.sh [source]` / `.ps1 [-Source]` | Installs uv, notwik-semantic (`uv sync --frozen`) and the model; run from Settings → Semantic search → Install |
| `cd packages/semantic && uv sync && uv run notwik-semantic serve --data <dir>` | Semantic sidecar on 127.0.0.1:7731 (token in `<dir>/token`); tests: `uv run pytest` |
| `npm run build` | Vite build of the app frontend |
| `npm run tauri -- dev` | Run the app (Vite on :5180) |
| `./run.sh` (Linux) | `npm ci` only if `node_modules` is missing or older than the lock file; rebuilds `dist/notwik-mcp.mjs` when core/mcp sources are newer; hints when the semantic venv is missing; then `tauri dev`. Semantic search and the MCP server are started by the app from its Settings |
| `run.cmd` (Windows) | Same in the Windows clone `%LOCALAPPDATA%\notwik-win`: checks it exists, resets it to `origin/master` (stops when it holds own changes or commits), `npm ci` only if `node_modules` is missing or older than the lock file, rebuilds `dist/notwik-mcp.mjs` when core/mcp sources are newer, then `tauri dev` |
| `npm run tauri -- build --debug --no-bundle` | Debug binary with embedded `dist/` (WSL: set `CARGO_TARGET_DIR` outside /mnt/c) |
| `npm run import:obsidian -- <vault> <docRoot> <folder>... [--exclude=<folder>]...` | Convert vault folders to HTML notes: title/tags/author/status/created/updated → `<title>`/keywords/author/status/created/modified, other keys → `<meta name>`; wikilinks → relative anchors |
| `notwik --paths` | Prints which rule chose the folders and the config, data and cache folders, then exits |
| `notwik --config <dir>` | Uses `<dir>/config`, `<dir>/data`, `<dir>/cache`; first found wins: `--config`, `NOTWIK_CONFIG_DIR`, `notwik-data/` next to the executable (only if it exists), OS folders (D63) |
| `NOTWIK_SELFTEST=<out.html> notwik <note.html>` | Self-test in native webview: editor round-trip + storage steps in `<out>.docroot-<ts>`; prints JSON, exit 0 = pass; add `NOTWIK_CONFIG_DIR=<tmp>` to keep your settings untouched |

## Module Responsibilities

| Module | Responsibility |
|--------|----------------|
| `scripts/bump-version.mjs` | `copies()` every version copy (workspace package.json, package-lock.json, tauri.conf.json = `../package.json`, Cargo.toml, Cargo.lock), `check()` exits 1 on a mismatch, `bump(x.y.z)` rewrites them, typecheck + test, commit `Release vX.Y.Z`, annotated tag; refuses a dirty tree or an existing tag |
| `scripts/build-release.mjs` | `version()` from `app/package.json` (checked against HEAD's tag), sidecar copy with target triple, release config, `tauri build`, portable zip via `Compress-Archive` |
| `scripts/obsidian-to-notwik.mjs` | markdown-it + yaml; wikilink inline rule, `.md` hrefs → `.html`, callouts → styled blockquote, `- [ ]` → checkbox; `projects/<slug>/dev/{TASK,PROGRESS,DECISIONS}.md` → D55 form (states as text, no linkify/HTML, decision fields as paragraphs); wikilink paths resolve by tail (`projects/x/y` → `mimir-kb/projects/x/y`); `<folder>/.mimir.yaml` `usage` → `<folder>/.notwik.yaml` `description` |
| `packages/core/src/note.ts` | `splitNote` / `joinNote` — editor only sees body, head stays byte-exact |
| `packages/core/src/note-format.ts` | `NoteFormat` (`readOnly`, `handles`, `html`, `read` → `NoteInfo`, `chunks`, `newDocument`), `htmlFormat`, `noteFormats` (html, markdown), `formatFor(path)`; used by `NoteIndex`, `NoteSession` and `createNote` |
| `packages/core/src/markdown.ts` | `markdownFormat` (read only, `.md`): `splitFrontmatter` (title, tags as list or comma text, author, status, created/date, modified/updated), `markdownHtml` (marked, GFM); wikilinks and callouts are not interpreted |
| `packages/core/src/sanitize.ts` | `sanitizeBody` — strip scripts, handlers, iframes; keep style/class/data-*/SVG/custom elements |
| `packages/core/src/normalize.ts` | `canonical`, `diffLines`, `diffHtml` — attribute order, CSS and boolean-attr normalization |
| `packages/core/src/meta.ts` | Title, tags and properties (author, status, created, modified) in head via string surgery (rest byte-exact); `newNoteDocument` per spec §2 |
| `packages/core/src/paths.ts` | Path normalization/validation, `fileStemFromTitle`, `uniqueName`, `childNames`, `noteStem` (.html/.md), `isNotePath` (.html), `isMarkdownPath`, `isDocumentPath` (both), `assetsDirFor`, `remapPath`, `containingFolder(path, folders)` (case ignored) |
| `packages/core/src/remote.ts` | `blockRemote` prefixes loading URLs, `restoreRemote` strips the prefix textually |
| `packages/core/src/html-scan.ts` | `openTags(source, name)`, `TagScanner` (`tagEnd`, `commentEnd`, `elementEnd`) — no backtracking regular expressions over whole notes |
| `packages/core/src/links.ts` | `findAnchors`, `resolveHref`, `relativeHref`, `rewriteLinks`, `updateLinksAfterMove` |
| `packages/core/src/note-index.ts` | `NoteIndex` — update, serialize/restore, search, tags, backlinks, broken, orphans |
| `packages/core/src/search.ts` | `search`, `searchNotes`, `bodyText`, `fold` |
| `app/src/editor/links.ts` | `setupLinks`, `insertLink`; stops the link plugin from opening windows; Ctrl+click also in read-only mode (capture listener) |
| `app/src/theme.ts` | `lightPalette()` for pasted colors; default UI theme (`--nw-<key>` colors), `darkTheme`, `paperTheme`, `applyTheme` sets them on `:root` (dark background → `color-scheme: dark` and dark editor skin), `themeTemplate` builds the theme file text |
| `app/src/theme-files.ts` | `startTheme`, `reloadTheme`, `chooseTheme`, `openThemesFolder`: theme files over the `themes_*` commands; never fails, problems become warnings |
| `packages/core/src/folder-meta.ts` | `FOLDER_META_FILE`, `parseFolderMeta(text) -> {description, semanticSearch}` (damaged = defaults), `readFolderMeta(storage, dir)`, `writeFolderMeta(storage, dir, {description?, semanticSearch?})` (keeps other keys; empty file removed; damaged file refused with `FolderMetaError`), `semanticExcludedFolders(storage, entries)` |
| `packages/core/src/trash.ts` | `TRASH_DIR`, `isTrashPath`, `withoutTrash(entries)` (the app's tree and index, T149), `moveToTrash(storage, paths, by?)` → `<stamp>/<path>` + `.notwik-deleted.json`, `listTrash(storage, entries) -> TrashItem[]` (newest first; old items without manifest guessed; restored ones skipped), `restoreFromTrash` (free name, assets follow), `purgeTrash(storage, ids \| 'all')` |
| `packages/core/src/theme-file.ts` | `parseThemeFile(text, keys)` → values + warnings with line numbers; `themeFileText`; `colorIsDark` |
| `packages/core/src/palette.ts` | `paletteNames` (18), `blockAliases` (`nw-note` → blue, `nw-warn` → amber, `nw-ok` → green, `nw-bad` → red), `lightPaletteColors`, `paletteThemeEntries` |
| `packages/core/src/devlog.ts` | `devSkeleton(kind, slug, today)`, `addTask`, `setTaskState`, `parseTasks`, `appendLog`, `addDecision`, `setDecisionStatus`, `parseDecisions`, `checkSlug`, `devDir(slug)` = `projects/<slug>/dev`; body HTML in, body HTML out; `DevlogError` |
| `packages/core/src/chunks.ts` | `chunkBody(body, size?)` → `{ heading, text }[]`; `NoteFormat.chunks(content)` uses it |
| `packages/core/src/semantic.ts` | `SemanticIndex` (`available`, `sync`, `upsert`, `remove`, `search`), `NullSemanticIndex`, `HttpSemanticIndex(url, token, fetch?)`, `SemanticUnavailableError` |
| `packages/core/src/semantic-sync.ts` | `SemanticSync(storage, index, excluded?)`: `syncAll(entries, progress?)`, `upsert(entry)`, `remove(paths)`; notes in `excluded` folders (and below) are left out, so the service drops them |
| `app/src/services.ts` | `ServiceControl`: `load` (MCP settings, usage log default, `paths_info`), `refresh` (`services_status`), `applyMcp(settings)`, `refreshSoon`; `openAppFolder(kind)` |
| `app/src/semantic.ts` | `Semantic`: `load`, `apply({enabled, executable})`, `install()` (runs the script, polls `semantic_install_status`), `syncSoon` (called by `DocRoot.onRefreshed`), `search(query)`; status in `AppState.semanticStatus` |
| `app/src/update-check.ts` | `newerRelease(current, fetch?)` → `{version, url}` or null (GET `api.github.com/repos/Seesa-cz/notwik/releases/latest`, errors = null), `isNewer(a, b)`; called once in `App.start()` on desktop when `settings_check_updates` is on; banner in `App.svelte` |
| `packages/core/src/html-profile.ts` | `checkHtmlProfile(body, palette?)` → `{ html, issues }`; warns about unknown/doubled classes, invisible white text, `<style>`, foreign inline styles |
| `packages/core/src/color-classes.ts` | `normalizeColors(html, palette)` → html + reported changes; `inlinePaletteColors(html, palette)` (classes → inline styles); `nearestPaletteName`, `parseCssColor`; palette = Light values passed by the caller |
| `packages/core/src/code-highlight.ts` | `CODE_LANGUAGES`, `TOKEN_KINDS`, `normalizeCodeLanguage`, `languageTagFromClass`, `codeLanguageLabel`, `tokenizeCode(lang, code)` → `{kind, start, end}[]` |
| `app/src/editor/skin.ts` | HugeRTE UI skin (oxide / oxide-dark) as one `<style>`; `setEditorSkin(dark)` switches it live |
| `app/src/editor/content-theme.ts` | `contentThemeCss(values)`, `paletteSwatches(kind)`, `setContentTheme(values)` (called by `applyTheme`), `followContentTheme(editor)` keep a `<style>` in every editor iframe current |
| `app/src/editor/lang-cs.ts` | `czech` — key = English text HugeRTE asks for, value = Czech; registered with `hugerte.addI18n('cs', …)`, used when the UI language is Czech |
| `app/src/editor/palette-colors.ts` | `paletteColorOptions()` (color menus = palette swatches), `setupPaletteColors(editor)` overrides `mceApplyTextcolor` / `mceRemoveTextcolor` to apply and clear `nw-<name>` / `nw-bg-<name>`; an old inline color of the same kind is replaced |
| `app/src/editor/clipboard-colors.ts` | `setupClipboardColors(editor)` patches `clipboardData.setData` of copy/cut; `resolveClipboardHtml` keeps the HugeRTE mark comment |
| `app/src/ui/PickerDialog.svelte` | Generic picker (`items`, `filter`, `key`, `label`, `detail?`, `done`); used for folders and notes |
| `app/src/ui/LinksPanel.svelte` | Backlinks and broken links of the open note |
| `packages/core/src/assets.ts` | `addAsset`, `imageTypeOfName`, `localizeImages`, `unlocalizeImages` |
| `app/src/editor/images.ts` | `setupImages`, `claimImageContent` (WebKitGTK blob/file URI): rasters become assets, SVG is inlined |
| `app/src/editor/placeholder.ts` | `placeholderCss`, `setupPlaceholder` |
| `app/src/editor/checklist.ts` | `setupChecklist`, `toggleChecklist` |
| `app/src/editor/code-blocks.ts` | `setupCodeBlocks`, `applyCodeBlock`, `setBlockLanguage`, `getBlockLanguageTag`: toolbar split button, in-place Enter/Tab/paste inside `<pre>`, `CSS.highlights`, floating corner language selector + Copy |
| `app/src/editor/note-editor.ts` | `NoteEditor` — load/get body (read-only mode without toolbar for Markdown), paste filter, `allowRemote` |
| `app/src/editor/scroll-lock.ts` | `lockScroll(left, right)`: both windows scroll by the same pixels, returns unlock |
| `app/src/app-state.svelte.ts` | `AppState` — reactive window state (`$state`/`$derived`), `sync()`, `report(e)`, tree selection (`reveal`, `selectNote`, `targetDir`, `expandAll`), scroll lock (`toggleLock`, `unlock`); `noteNode(path)` |
| `app/src/dialogs.svelte.ts` | `Dialogs` — `ask`, `askUnsaved`, `pickNote`, `pickFolder`, `menu`, `settingsOpen`, `tagDialogOpen`, `anyOpen` |
| `app/src/doc-root.ts` | `DocRoot(app, queue, tabs, saving)` — `refresh`, `openDocRoot` (inside the queue), `rebuildIndex` (queued), `chooseDocRoot`, `close`; indexing progress in `app.indexing`; index cache saved 2 s after a change, watcher events handled 200 ms after the last one |
| `app/src/editors.ts` | `Editors(app, dialogs, queue, tabs, saving, docRoot, keys)` — `mountEditor` (Svelte action), `showNote(path, newTab?)`; insert/follow note links, images to assets; `WindowKeys` forwarded from the editor frame |
| `app/src/file-ops.ts` | `FileOps(app, dialogs, queue, tabs, saving, docRoot)` — `newNote`, `newFolder`, `rename`, `move`, `moveTo`, `remove`, `paste`, `copied`, `fsPath`, `copyText`, `editFolderText`, `setSemanticSearch(dirs, on)`; `entryLabel`, `folderLabel`, `filterFolders` |
| `app/src/menus.ts` | `Menus(app, dialogs, tabs, docRoot, fileOps, showNote)` — `openMenu` (tree entry or DocRoot; folders get "Semantic search enabled/disabled" (text shows the state, click switches), disabled when inherited), `openPathMenu`, `openTabMenu`, `openAppMenu` (Choose DocRoot (desktop only), Trash (disabled without a DocRoot), Settings); Markdown notes get only open in new tab and copy paths |
| `app/src/queue.ts` | `Queue(report, after)`, `run(task)` — tasks one after another; errors reported, `after` runs after each |
| `app/src/tab.ts` | `Tab`: its own HugeRTE editor and `NoteSession`, so undo history and caret survive switching |
| `app/src/saving.ts` | `Saving(app, dialogs, queue, tabs, refresh)` implements `TabGuard` — `saveTabs`, `leave`, `releaseCurrent`, `savedFirst`, `changed`, `applySettings`, `save`, `saveCopy`, `resolve`, `changeTags`, `changeProperty`, `authorEntered` |
| `app/src/tabs.ts` | `Tabs(app, queue, guard, docRootUrl)` — `openNote`, `activate`, `focusPane`, `openRight`, `closeSide`, `closeTab`, `dropTab`, `dropClosed`, `reorderTab`, `cycleTab`, `storeTabs`, `restoreTabs`; `TabGuard` = what saving must answer before closing or replacing |
| `app/src/ui/SettingsDialog.svelte` | Edit application settings (applied together with Apply); fixed-size dialog, left list of section names scrolls the right panel to a section and marks the visible one; actions at once: open themes folder, reload themes, install semantic search (status line, fills the program path), rebuild the note index, open the app folders; Semantic search lists the excluded categories of the open DocRoot (add via category picker, remove; Apply writes `semantic_search` in their `.notwik.yaml`) |
| `app/src/ui/TrashDialog.svelte` | Trash window (T153) from the App menu; holds `TrashSection` and a Close button |
| `app/src/ui/AboutDialog.svelte` | About window (T168) from the App menu: 128 px icon (`/favicon.svg`), version from `app/package.json`, repository link opened with `openUrl` |
| `app/src/ui/TrashSection.svelte` | Content of the Trash dialog (T150) over `TrashActions` (`app/src/trash-actions.ts`); desktop purge goes through the DocRoot's remove = OS trash, web purge erases |
| `app/src/ui/UnsavedDialog.svelte` | Ask what to do with unsaved notes |
| `app/src/ui/ContextMenu.svelte` | Context menu; items with `checked` render as `menuitemcheckbox` |
| `app/src/ui/TabBar.svelte` | Tab strip: activate, close, unsaved and conflict marks |
| `app/src/ui/PropertiesPanel.svelte` | Show and edit properties of the open note; `readOnly` (Markdown): read-only fields, tags as chips |
| `app/src/ui/TagBar.svelte` | Edit tags inside the properties panel |
| `packages/core/src/storage.ts` | `Storage` interface of a DocRoot (local FS implementation in the app); `writeText(path, content, expected?)` fails over a newer version; `updateText(storage, path, change)` = read-modify-write that runs again on one |
| `app/src/storage/local-fs.ts` | `LocalFsStorage.open(root, create)` implementing `Storage` |
| `app/src-tauri/src/doc_root.rs` | DocRoot state, `image_mime`, `resolve` (no `..`, absolute, drive or symlink escape), `write_atomic` (temp file + rename; also used for settings.json), `write_text_over` (refused over a newer version), delete to OS trash, watcher → `doc-root-change` (access events ignored) |
| `packages/core/src/tree.ts` | `buildTree` — folders, notes and Markdown notes (`readOnly: true`); hides dot entries and `.assets` |
| `packages/core/src/doc-root-ops.ts` | `createNote`, `createFolder`, `copyNote`, `renameEntry`, `renameProblem`, `moveEntry`, `removeEntry`, `assertPathLength`; new paths (incl. contents and assets of moved entries) refused over the OneDrive limit counted from `Storage.root` |
| `packages/core/src/session.ts` | `NoteSession` — never overwrites an externally changed file silently; a read-only format is shown rendered (`EditorPort.load(..., readOnly)`), never dirty or written, tags/properties from its frontmatter |
| `app/src/main.ts` | Chooses UI or self-test |
| `app/src/platform.ts` | `WEB` — true in the web build (`vite --mode web`); hides desktop-only UI (DocRoot chooser, MCP and semantic service settings, themes folder) |
| `app/src/web/shim.ts` | Tauri internals for the browser: `invoke` → `POST /api/invoke/<cmd>` (binary write with `x-path`), SSE `/api/events` → `doc-root-change`, `convertFileSrc` → `/docroot/`, opener → `window.open`; `signedOut` sends the user to the portal login |
| `app/src/web/main.ts` | Web entry: `installShim()`, then `../main` |
| `app/src/web/WebHeader.svelte` | Web header: app name, portal user; menu: create access token (name, validity; shown once), token list with delete, log out (`/_auth/logout`) |
| `app/src/App.svelte` | Creates and wires AppState, Dialogs, Queue, Tabs, Saving, DocRoot, FileOps, Editors, Menus; File actions icons, note bar, banners, dialogs, window keys, startup and window close |
| `app/src/selftest.ts` | CSP checks, editor round-trip, storage steps |
| `app/src/i18n/index.ts` | `t` = strings of the language chosen at startup (`setLanguage` in `main.ts`, from `settings_language`); `errorText(e)`; `dateLocale()` |
| `app/src/i18n/cs.ts`, `en.ts` | The UI strings per language, `Strings` type |
| `app/src/ui/Navigation.svelte` | Navigation panel width and collapsing (also in a narrow window); parts named: App menu, Navigation toggle |
| `app/src/ui/Tree.svelte` | Tree rendering, selection, drag & drop; guide lines ├ └ │ under the parent arrow in `--nw-tree-line` (CSS, prop `lines`) (not for Markdown notes, marked "MD"); entries in excluded folders in `--nw-tree-excluded` (full text color on hover) |
| `app/src/ui/TreePanel.svelte` | Tree container: F2/Del/Ctrl+C/V keys, click and context menu on empty space, drag & drop target check, spring-open, drag label; `dragOutside()`; props `app`, `fileOps`, `menu`, `open`; tooltip "Semantic search off" after the pointer rests 2 s on an excluded entry |
| `app/src/ui/EditorArea.svelte` | Editor frames in creation order (hidden ones stay mounted), divider and split, shared toolbar height and `:global(.tox-…)` CSS (D27); props `app`, `mount` |
| `app/src/ui/Dialog.svelte` | Modal prompt (with an optional check of the value) and confirmation |
| `app/src/ui/types.ts` | `NavigationState`, `MenuItem`, `UnsavedChoice`, `UnsavedQuestion`, `Autosave`, `SemanticSettings`, `SemanticInstallStatus`, `McpSettings`, `ServiceState`, `ServicesStatus`, `SemanticStatus`, `PathSource`, `AppPaths`, `AppFolder`, `TagSort`, `TabView` |
| `app/src-tauri/src/dropped.rs` | `read_dropped_image(uri)` — extension, content and size checked |
| `app/src-tauri/src/index_cache.rs` | `index-<hash of DocRoot>.json` in the app cache dir |
| `app/src/ui/SearchPanel.svelte` | Search, tag filter button (indexing progress bar while the index is built), results |
| `app/src/ui/TagDialog.svelte` | Choose the tags to filter by |
| `app/src-tauri/src/settings.rs` | `settings.json`: last DocRoot, default note author, open tabs per DocRoot, autosave, navigation panel, tag order, theme, semantic switch and program path, MCP switch/port/write folder |
| `app/src-tauri/src/services.rs` | `Services` state with one `Slot` per service; `apply()` after startup and every change of the settings or DocRoot; `stop_all()` on exit and before a restart; MCP: `notwik-mcp[.exe]` next to the app's executable, else `node <repo>/packages/mcp/dist/notwik-mcp.mjs`; sidecar: path from the settings, else the repository venv (`NOTWIK_REPO`); token in `<app data>/semantic/token`, logs in `<app data>/logs/`, started pids in `<app data>/services.pids` (leftovers of a killed run are ended at the next start); Windows: `bind_to_app()` puts each service into the app job object `app_job()` (KILL_ON_JOB_CLOSE), so a killed app takes its services along (D79) |
| `app/src-tauri/src/themes.rs` | `themes/<name>.txt` in the app config dir: list, read, install the built-in template, open the folder |
| `app/src-tauri/src/semantic_install.rs` | `semantic_install()` starts the script (next to the app, else the resource folder (`/usr/lib/notwik` of the .deb), else `packages/semantic/install/`; a release build sets `NOTWIK_SEMANTIC_REF=v<version>`) with output in `<data>/logs/semantic-install.log`; on `NOTWIK_SEMANTIC_EXE=<path>` saves the path and applies the services; `semantic_install_status()` |
| `app/src-tauri/src/paths.rs` | `paths()` (chosen once) → `{source: argument|environment|portable|system, config, data, cache}`; rules 1–3 = one root with config/, data/, cache/; system = `<config_dir>/notwik[-dev]`, `<data_local_dir>/notwik[-dev]`, `<cache_dir>/notwik[-dev]` (Windows: `<data>/cache`); `webview_dir()` = `<data>/webview`; debug build on system folders copies settings.json and themes from `dev.notwik.app` once; `--paths`, bad `--config` exits 2 |
| `app/src/editor/hugerte-setup.ts` | `createHugeRte(target, {height, paste, checklistLabel, links})`, `selectTextIn(editor, text)` |
| `app/src-tauri/src/lib.rs` | Self-test commands; with `NOTWIK_SELFTEST` the first CLI argument is the note; the main window (`create: false` in tauri.conf.json) is built in `setup` with the webview data folder |

## API / Interface

| Symbol | Signature |
|--------|-----------|
| `@notwik/core` | `splitNote(src): NoteParts`, `joinNote(parts): string`, `sanitizeBody(html): string`, `canonical(html): string[]`, `diffLines(a, b): string[]`, `diffHtml(a, b): string[]` |
| `NoteParts` | `{ prefix: string; body: string; suffix: string }` |
| `@notwik/core` meta | `readTitle(prefix)`, `setTitle(prefix, title)`, `readTags(prefix)`, `setTags(prefix, tags)`, `parseTags(s)`, `newNoteDocument(title, tags?, lang?, properties?)`, `readMeta(prefix, name)`, `setMeta(prefix, name, value)`, `readProperties(prefix)`, `isoTimestamp(date)`, `escapeText(s)`, `escapeAttr(s)` |
| `@notwik/core` paths | `normalizeDocRootPath`, `joinDocRootPath`, `dirname`, `basename`, `invalidNameReason`, `invalidPathReason(path, docRootOnDrive?)`, `fileStemFromTitle`, `noteFileName`, `uniqueName`, `childNames`, `isNotePath`, `noteStem`, `assetsDirFor`, `remapPath` |
| Sidecar HTTP | `GET /health`, `POST /v1/sync {notes:[{path,stamp}]} → {stale, removed}`, `/v1/upsert {notes:[{path,stamp,title,tags,chunks:[{heading,text}]}]}`, `/v1/remove {paths}`, `/v1/search {query,k?,mode?,tags?,tag_mode?,folder?} → {hits}`; `Authorization: Bearer <token>` |
| MCP tools | `notwik_list({category?})`, `notwik_read({path, offset?, limit?})` (`content` = body only: inner `<body>` HTML or Markdown body without frontmatter; lines, negative offset = from the end, `total_lines`), `notwik_search({query?, tags?, tag_mode?: or|and, mode?: fulltext|semantic|hybrid, category?, k?})` → `{hits, indexing?}` (never waits for embedding; `tag_mode` defaults to `or`; `k` up to 100; empty query = list by tags/category), `notwik_tags({prefix?, limit?})` (prefix ignores case and accents, limit keeps the most used, result alphabetical), `notwik_reindex()`, `notwik_categories({category?})` → `[{category, description, notes, semanticExcluded?}]` (categories at and below category, '' = root, hidden ones left out, notes counted directly in the category), `notwik_set_category({category, description})` (creates or updates category description inside write scope, non-empty required), `notwik_patch({path, old, new, replace_all?})`, `notwik_move({path, new_path})` (target category must be described; assets and links follow), `notwik_delete({path})` (to `.notwik-trash/<time>/` in the DocRoot, D54), `notwik_dev_task({project, id?, description?, ac?, state?, reason?, decision?})`, `notwik_dev_log({project, tasks, summary, implementation})`, `notwik_dev_decision({project, id?, title?, context?, decision?, rejected?, consequences?, tasks?, status?})` (notes `<write folder>/projects/<slug>/dev/*.html`, created when missing, D55, D56), `notwik_status()`, `notwik_links({path})`, `notwik_create({title, category?, body?, tags?, author?, status?})` (requires described category), `notwik_write({path, body})`, `notwik_set_properties({path, title?, tags?, status?, author?})` — server exposes `NOTWIK_INSTRUCTIONS` + `ToolAnnotations`; all writes are limited to the write folder; writes return the profile issues; JSON text results, errors as `isError` |
| `Storage` | `root?` (DocRoot location on disk, for the path length), `list()`, `readText(p)`, `writeText(p, s)`, `writeBinary(p, bytes)`, `mkdir(p)`, `rename(a, b)`, `remove(p)`, `watch(cb) → unsubscribe` |
| `@notwik/core` UI logic | `buildTree(entries)`, `createNote(storage, dir, title, author?, now?)`, `createFolder(storage, dir, name)`, `copyNote(storage, path, dir, now?)`, `renameEntry(storage, path, kind, name)`, `renameProblem(entries, path, kind, name, root?): DocRootOpError or null`, `assertPathLength(root, ...paths)` (throws `DocRootOpError` 'too-long'), `moveEntry(storage, path, dir)`, `new NoteSession(storage, editorPort, now?)`: `open`, `save`, `checkExternal`, `discard`, `overwrite`, `saveAs`, `renamed`, `close`, `tags`, `setTags`, `properties`, `setProperty`; `blockRemote(html)`, `restoreRemote(html)`; `new NoteIndex()`: `update(storage, entries, progress?(done, total))`, `serialize`, `restore`, `search(query, tags)`, `tags`, `statuses`, `notes`, `backlinks(path)`, `broken(path)`, `orphans(path)`; `updateLinksAfterMove(storage, from, to)`; `removeEntry(storage, path, kind)` |
| Dropped files | `read_dropped_image(uri) -> bytes` |
| Index cache commands | `index_load(docRoot) -> string or null`, `index_save(docRoot, data)` |
| Language settings | `settings_language() -> "cs" or "en"`, `settings_set_language(language)`; applied after a restart (the app asks and calls `app_restart()` after unsaved notes are settled) |
| Semantic and MCP services | `settings_semantic() -> {enabled, executable}`, `settings_set_semantic(enabled, executable)` (empty, the saved one or the one picked by `semantic_choose_program(title) -> path` or null), `semantic_install()`, `semantic_install_status() -> {state: idle|running|done|failed, detail}`, `settings_mcp() -> {enabled, port, writeDir, usageLog, usageLogPath, requireToken}`, `settings_set_mcp(enabled, port, writeDir, usageLog, usageLogPath, requireToken)` (start/stop the process), `mcp_token() -> token`, `mcp_usage_log_default() -> path`, `services_status() -> {semantic, mcp}` each `{state: off|running|failed, detail}`, `semantic_connection() -> {url, token}` or null; MCP env set by the app: `NOTWIK_MCP_PORT`, `NOTWIK_WRITE_DIR`, `NOTWIK_SEMANTIC_TOKEN_FILE`, `NOTWIK_MCP_TOKEN_FILE` |
| Settings commands | `settings_doc_root() -> path or null`, `settings_set_doc_root(path)`, `settings_author() -> name or null`, `settings_set_author(author)`, `settings_tabs(docRoot) -> {tabs, active, side}`, `settings_set_tabs(docRoot, tabs, active, side)`, `settings_autosave() -> {enabled, seconds}`, `settings_set_autosave(enabled, seconds)`, `settings_navigation() -> {width, collapsed}`, `settings_set_navigation(width, collapsed)`, `settings_tag_sort() -> 'name' or 'count'`, `settings_set_tag_sort(sort)`, `settings_theme() -> name or null`, `settings_set_theme(name)` |
| Theme commands | `themes_list() -> names`, `theme_read(name) -> text`, `theme_install(name, text)` (keeps an existing file), `themes_dir_open()` |
| Folder commands | `paths_info() -> {source, config, data, cache}`, `paths_open(kind: config|data|cache)` (creates and opens the folder; settings dialog section Locations) |
| Tauri commands | `load_note() -> {path, content, selftestOut} or null`, `read_note(path) -> string`, `write_note(path, content)` (self-test only: path must equal NOTWIK_SELFTEST), `selftest_finish(report, ok)`, `app_restart()` |
| DocRoot commands | `doc_root_choose(title) -> folder` or null (system dialog), `doc_root_open(root, create) -> canonical root` (only the picked or the saved folder), `doc_root_list() -> Entry[]`, `doc_root_read(path)`, `doc_root_write(path, content)`, `doc_root_write_binary(raw body, header x-path)`, `doc_root_mkdir(path)`, `doc_root_copy(from, to)`, `doc_root_rename(from, to)`, `doc_root_remove(path)`, `doc_root_watch()`, `doc_root_unwatch()`; event `doc-root-change {kind, paths}`; URL scheme `docroot://localhost/<encoded path>` (images only) |

## How to Add X

| Task | Steps |
|------|-------|
| MCP tool | Method in `packages/mcp/src/tools.ts` (test in `test/tools*.test.ts`), `server.registerTool` in `src/register.ts`, name in `test/server.test.ts` |
| Note format (file type) | `NoteFormat` in `packages/core/src/<format>.ts` (`readOnly`, `handles`, `html`, `read`, `chunks`, `newDocument`), add it to `noteFormats` in `note-format.ts`, extend `isDocumentPath` in `paths.ts`; read-only formats need no app change (session, tree, menus follow `readOnly`) |
| Category setting | Key in `packages/core/src/folder-meta.ts` (`FolderMeta`, `parseFolderMeta`, `writeFolderMeta`), test in `test/folder-meta.test.ts`; UI in `app/src/menus.ts` / `SettingsDialog.svelte`, MCP in `tools.ts` `categories()` |
| Core function | Add to `packages/core/src/<module>.ts`, export from `src/index.ts`, test in `test/<module>.test.ts` |
| Tauri command | `#[tauri::command] fn` in `app/src-tauri/src/lib.rs` (or a module like `doc_root.rs`, declared with `mod` in `lib.rs`), register in `generate_handler!`, call via `invoke` from `app/src`, mock it in `app/e2e/app-harness.ts` |
| Storage backend | Implement `Storage` from `@notwik/core`; DocRoot-relative '/' paths, validate with `normalizeDocRootPath` |
| UI text | Add the key to `app/src/i18n/cs.ts` and `en.ts` (typecheck enforces both); never inline in components |
| UI language | Add the code to `Language` / `LANGUAGES` / `STRINGS` in `i18n/index.ts`, a file like `en.ts`, an option in the settings dialog, `language()` in `settings.rs` |
| App UI test | Test in `app/e2e/app.spec.ts`; a new `invoke` command needs a handler in `commands` of `app/e2e/app-harness.ts`, new seed data a field in `FakeSeed` |
| Editor text in Czech | Add the English key and its translation to `app/src/editor/lang-cs.ts` (collect missing keys by wrapping `hugerte.util.I18n.translate` and opening the menu or dialog); a missing key stays English |
| Editor option / toolbar button | `app/src/editor/hugerte-setup.ts` |
| Windows build | Use the clone `%LOCALAPPDATA%\notwik-win` (pulls from `C:\_dev\notwik`, commit first): `run.cmd` for dev, `npm run release` there for the installer and zip; do not share node_modules with WSL |
| File shipped with the app | Release: add it in `scripts/build-release.mjs` (`bundle.resources` for deb/NSIS, copy into the portable stage); runtime lookup: next to the exe (`services::beside_exe`), then `app.path().resource_dir()`, then the repository |
| Backend command | Rust `#[tauri::command]` (see Tauri command), the same name in `packages/web/src/commands.ts` (web version; desktop-only features answer with an error or a neutral value), and the e2e fake |
| App folder / setting file | Take the folder from `paths::paths()` (`config`, `data`, `cache`); never from Tauri's `app_*_dir` (they ignore `--config` and the portable mode) |
| Release | `npm run bump X.Y.Z` (all version copies, commit, tag), `git push --follow-tags`, `npm run release` on Linux (`CARGO_TARGET_DIR` outside /mnt/c) and in the Windows clone; push the tag so a release's semantic install finds its sidecar |
| App icon | Edit `app/src-tauri/icons/icon.svg`, copy it to `app/public/favicon.svg`; `cd app && npx tauri icon src-tauri/icons/icon.svg -o <tmp>`, copy over only the files already in `icons/`, `icon.ico` also to `app/public/favicon.ico` |
