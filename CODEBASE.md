# CODEBASE — notwik

## Repository Structure

```
notwik/
├── README.md                         # Project goals and note format
├── CODEBASE.md                       # This map
├── .gitignore                        # Ignore rules (dev history files, node_modules, Tauri build, test output)
├── .nvmrc                            # Node 26 LTS for WSL/nvm
├── package.json                      # npm workspaces root (packages/core, app); typecheck/test/build/tauri scripts
├── packages/
│   └── core/                         # @notwik/core — reusable TS module, no Tauri imports (D1)
│       ├── package.json              # Source exports (src/index.ts), vitest + jsdom
│       ├── tsconfig.json             # Strict TS, noEmit
│       ├── vitest.config.ts          # jsdom environment, test/**/*.test.ts
│       ├── src/
│       │   ├── index.ts              # Public API re-exports
│       │   ├── note.ts               # Byte-exact split of note file into head prefix / body / suffix
│       │   ├── sanitize.ts           # DOMPurify config (spec T2 §6)
│       │   ├── normalize.ts          # Canonical DOM form + line diff for loss detection
│       │   ├── meta.ts               # <title> / <meta name=keywords> read+write in head, new note skeleton
│       │   ├── paths.ts              # Vault-relative paths, OneDrive/Windows name rules, unique names, assets dir
│       │   └── storage.ts            # Storage interface (list/read/write/mkdir/rename/remove/watch)
│       └── test/
│           ├── fixtures/             # sample-note.html (all content types), paste-fragment.html (malicious paste)
│           ├── note.test.ts          # split/join round-trip
│           ├── meta.test.ts          # title/tags edits change only their element
│           ├── paths.test.ts         # path normalization, name validation, file names from titles
│           ├── sanitize.test.ts      # active content removed, foreign HTML/SVG kept
│           └── normalize.test.ts     # canonicalization and diff
├── app/                              # @notwik/app — Tauri 2 desktop app
│   ├── package.json                  # Vite, HugeRTE, Tauri CLI/API
│   ├── tsconfig.json                 # Strict TS, noEmit
│   ├── vite.config.ts                # ES2022 build target (top-level await)
│   ├── index.html                    # App page: Save button, status, editor container
│   ├── src/
│   │   ├── main.ts                   # Entry: load note from CLI arg, edit, save; NOTWIK_SELFTEST mode
│   │   ├── selftest-storage.ts       # Storage self-test run inside the native webview
│   │   ├── editor/
│   │   │   └── hugerte-setup.ts      # HugeRTE config keeping arbitrary HTML and SVG (D9) + selectTextIn
│   │   └── storage/
│   │       └── local-fs.ts           # LocalFsStorage: Storage over vault_* Tauri commands + vault-change events
│   └── src-tauri/
│       ├── Cargo.toml                # Crate notwik (lib notwik_lib)
│       ├── tauri.conf.json           # productName notwik, devUrl :5180, frontendDist ../dist, bundling off
│       ├── capabilities/default.json # Default core permissions
│       ├── icons/                    # Generated default icons
│       └── src/
│           ├── main.rs               # Binary entry
│           ├── lib.rs                # Command registration; load_note, read_note, write_note, selftest_finish
│           └── vault.rs              # vault_* commands: path containment, atomic write, listing, notify watcher; unit tests
└── spike/
    └── editor-roundtrip/             # T3 spike: TipTap vs HugeRTE (reference until V1, D13); own package.json, not a workspace
```

## Entry Points

| Command (repo root) | Purpose |
|---------------------|---------|
| `nvm use` | Switch to Node 26 LTS from `.nvmrc` (engines: node >=26) |
| `npm install` | Install all workspaces |
| `npm run typecheck` | `tsc` in every workspace |
| `npm test` | vitest in packages/core |
| `cd app/src-tauri && cargo test` | Rust unit tests (vault path containment, file ops) |
| `npm run build` | Vite build of the app frontend |
| `npm run tauri -- dev -- -- <abs path to note.html>` | Run app against a note (Vite on :5180) |
| `npm run tauri -- build --debug --no-bundle` | Debug binary with embedded `dist/` (WSL: set `CARGO_TARGET_DIR` outside /mnt/c) |
| `NOTWIK_SELFTEST=<out.html> notwik <note.html>` | Self-test in native webview: editor round-trip + storage steps in `<out>.vault-<ts>`; prints JSON, exit 0 = pass |
| `cd spike/editor-roundtrip && npm test` | Spike browser round-trip tests (Chromium + WebKit) |

## Module Responsibilities

| Module | Responsibility |
|--------|----------------|
| `packages/core/src/note.ts` | `splitNote` / `joinNote` — editor only sees body, head stays byte-exact |
| `packages/core/src/sanitize.ts` | `sanitizeBody` — strip scripts, handlers, iframes; keep style/class/data-*/SVG/custom elements |
| `packages/core/src/normalize.ts` | `canonical`, `diffLines`, `diffHtml` — attribute order, CSS and boolean-attr normalization |
| `packages/core/src/meta.ts` | Title and tags in head via string surgery (rest byte-exact); `newNoteDocument` per spec §2 |
| `packages/core/src/paths.ts` | Path normalization/validation, `fileStemFromTitle`, `uniqueName`, `assetsDirFor` |
| `packages/core/src/storage.ts` | `Storage` interface shared by local FS and later OneDrive cache |
| `app/src/storage/local-fs.ts` | `LocalFsStorage.open(root, create)` implementing `Storage` |
| `app/src-tauri/src/vault.rs` | Vault root state, `resolve` (no `..`, absolute, drive or symlink escape), atomic `write_text`, watcher → `vault-change` |
| `app/src/main.ts` | App bootstrap, save (Ctrl+S / button), self-test |
| `app/src/editor/hugerte-setup.ts` | `createHugeRte(target, height)`, `selectTextIn(editor, text)` |
| `app/src-tauri/src/lib.rs` | File IO commands; note path = first CLI argument; `NOTWIK_SELFTEST` env enables self-test |

## API / Interface

| Symbol | Signature |
|--------|-----------|
| `@notwik/core` | `splitNote(src): NoteParts`, `joinNote(parts): string`, `sanitizeBody(html): string`, `canonical(html): string[]`, `diffLines(a, b): string[]`, `diffHtml(a, b): string[]` |
| `NoteParts` | `{ prefix: string; body: string; suffix: string }` |
| `@notwik/core` meta | `readTitle(prefix)`, `setTitle(prefix, title)`, `readTags(prefix)`, `setTags(prefix, tags)`, `parseTags(s)`, `newNoteDocument(title, tags?, lang?)` |
| `@notwik/core` paths | `normalizeVaultPath`, `joinVaultPath`, `dirname`, `basename`, `invalidNameReason`, `invalidPathReason(path, vaultRootOnDrive?)`, `fileStemFromTitle`, `noteFileName`, `uniqueName`, `isNotePath`, `assetsDirFor` |
| `Storage` | `list()`, `readText(p)`, `writeText(p, s)`, `mkdir(p)`, `rename(a, b)`, `remove(p)`, `watch(cb) → unsubscribe` |
| Tauri commands | `load_note() -> {path, content, selftestOut}`, `read_note(path) -> string`, `write_note(path, content)`, `selftest_finish(report, ok)` |
| Vault commands | `vault_open(root, create) -> canonical root`, `vault_list() -> Entry[]`, `vault_read(path)`, `vault_write(path, content)`, `vault_mkdir(path)`, `vault_rename(from, to)`, `vault_remove(path)`, `vault_watch()`, `vault_unwatch()`; event `vault-change {kind, paths}` |

## How to Add X

| Task | Steps |
|------|-------|
| Core function | Add to `packages/core/src/<module>.ts`, export from `src/index.ts`, test in `test/<module>.test.ts` |
| Tauri command | `#[tauri::command] fn` in `app/src-tauri/src/lib.rs` (or a module like `vault.rs`), register in `generate_handler!`, call via `invoke` from `app/src` |
| Storage backend | Implement `Storage` from `@notwik/core`; vault-relative '/' paths, validate with `normalizeVaultPath` |
| Editor option / toolbar button | `app/src/editor/hugerte-setup.ts` |
| Windows build | Clone repo to a Windows-local folder, `npm ci`, `npm run tauri -- build --debug --no-bundle` (do not share node_modules with WSL) |
