# notwik

Obsidian-inspired personal knowledge base that stores notes as **HTML** instead of Markdown.

> Status: early development. Local DocRoot with a file tree, editor, links, images and search.

## Goals

- Notes are plain `.html` files: readable in any browser, no proprietary format.
- Rendering **and** WYSIWYG editing of:
  - common formatting (headings, bold/italic, lists, quotes, code, checklists — Markdown equivalents)
  - HTML colors (text and background)
  - tables
  - inline SVG graphics
- Links between notes, backlinks, and a graph of links / dependencies.
- The DocRoot is a plain local folder; sync between devices is left to an external client (for example [Insync](https://www.insynchq.com/) for OneDrive, Google Drive or Dropbox).
- Cross-platform: Windows and Linux first, Android later.

## Note format

```
DocRoot/
├── Topic.html            # one note = one UTF-8 HTML file, SVG inline
├── Topic.assets/         # raster images (jpg/png/webp) of Topic.html
│   └── diagram-01.png
└── Other note.html
```

- Internal links: standard relative anchors, e.g. `<a href="Other%20note.html">Other note</a>`.
- Scripts are never executed; content is sanitized on render.

## Install

Release builds are made with `npm run release` (see *Building a release*).

| System | File | Install | Uninstall |
|--------|------|---------|-----------|
| Linux (Debian/Ubuntu) | `notwik_<version>_amd64.deb` | `sudo apt install ./notwik_<version>_amd64.deb` | `sudo apt remove notwik` |
| Windows | `notwik_<version>_x64-setup.exe` | run it; installs for the current user only, no admin rights | *Settings → Apps → notwik* |
| Windows, portable | `notwik_<version>_x64_portable.zip` | unpack anywhere and run `notwik.exe` | delete the folder |

The MCP server (`notwik-mcp`) comes with the app and needs no Node. Semantic search is optional: *Settings → Semantic search → Install semantic search…* downloads uv, the `notwik-semantic` service and its model (about 120 MB).

### Where notwik keeps its files

The first rule that applies chooses one location; nothing is merged:

1. `notwik --config <folder>`
2. the environment variable `NOTWIK_CONFIG_DIR=<folder>`
3. a folder `notwik-data` next to the notwik executable (portable mode; the portable zip contains it)
4. the system folders:

| | Linux | Windows |
|---|---|---|
| settings, themes | `~/.config/notwik` | `%APPDATA%\notwik` |
| logs, service token, webview data | `~/.local/share/notwik` | `%LOCALAPPDATA%\notwik` |
| note index cache | `~/.cache/notwik` | `%LOCALAPPDATA%\notwik\cache` |

Rules 1–3 use `<folder>/config`, `<folder>/data` and `<folder>/cache`. A development build uses `notwik-dev` instead of `notwik`. `notwik --paths` prints the chosen folders; *Settings → Locations* shows them too. The notes themselves stay in the DocRoot folder you choose in the app.

### Building a release

On Linux `npm run release` builds the `.deb`; on Windows it builds the installer and the portable zip. The results go to `release/`. The version comes from the newest `vX.Y.Z` git tag. A release installs the semantic service of its own tag from GitHub, so push the tag before you share the build. On WSL, set `CARGO_TARGET_DIR` to a folder outside `/mnt/c`.

## Setup / usage

Requires Node 26 and Rust; on Linux also the Tauri system packages (`libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libxdo-dev`).

```bash
nvm use
npm install
npm run tauri -- dev
```

In the app, choose a DocRoot folder; it is remembered for the next start. Deleted notes and folders go to the OS trash. See `CODEBASE.md` for build and test commands.
