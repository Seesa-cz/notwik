# notwik

Obsidian-inspired personal knowledge base that stores notes as **HTML** instead of Markdown.

> Status: early development. Local DocRoot with a file tree, editor, links, images, fulltext and semantic search, read-only Markdown notes, MCP server.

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
├── Other note.html
├── Logs/
│   ├── .notwik.yaml          # category settings (optional, hidden in the tree)
│   └── 2026-12-11.md         # Markdown note: shown and searched, never edited
```

- Internal links: standard relative anchors, e.g. `<a href="Other%20note.html">Other note</a>`.
- Scripts are never executed; content is sanitized on render.
- **Markdown notes** (`.md`) are read only: rendered with [marked](https://marked.js.org/) (GitHub-flavored), the YAML frontmatter (`title`, `tags`, `status`, `author`, `created`/`date`, `modified`/`updated`) is shown as properties. They are found by fulltext, tag filter and semantic search and marked `MD` in the tree; notwik never renames, moves, deletes or writes them. Obsidian wikilinks and callouts are shown as plain text.

### Category settings

A category folder may hold a hidden `.notwik.yaml`; it travels with the category when it is renamed or moved:

```yaml
description: |
  What belongs in the category; shown to LLM clients by the MCP tool notwik_categories.
semantic_search: false   # leave the category and all its subcategories out of semantic search (fulltext still finds them)
```

Edit it when creating a category, from the category context menu (*Edit category description…*, *Semantic search enabled/disabled*), from *Settings → Semantic search → Excluded categories*, or by hand. Notes in a category without semantic search are shown dimmed in the tree. Other keys and comments in the file are kept.

## Install

Release builds are made with `npm run release`; see `BUILD.md` for building from source.

| System | File | Install | Uninstall |
|--------|------|---------|-----------|
| Linux (Debian/Ubuntu) | `notwik_<version>_amd64.deb` | `sudo apt install ./notwik_<version>_amd64.deb` | `sudo apt remove notwik` |
| Windows | `notwik_<version>_x64-setup.exe` | run it; installs for the current user only, no admin rights | *Settings → Apps → notwik* |
| Windows, portable | `notwik_<version>_x64_portable.zip` | unpack anywhere and run `notwik.exe` | delete the folder |

The MCP server (`notwik-mcp`) comes with the app and needs no Node. Semantic search is optional: *Settings → Semantic search → Install semantic search…* downloads uv, the `notwik-semantic` service and its model (about 120 MB).

Prerequisite of semantic search on Windows: the **Microsoft Visual C++ Redistributable (x64)**, which `onnxruntime` loads. A clean Windows may lack it; the install then ends with `DLL load failed while importing onnxruntime_pybind11_state`. Install it with `winget install Microsoft.VCRedist.2015+.x64` or from <https://aka.ms/vs/17/release/vc_redist.x64.exe>, then run the install again. Python is not needed: uv fetches Python 3.13 itself.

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

## Setup / usage

Requires Node 26 and Rust; on Linux also the Tauri system packages (see *Prerequisites* in `BUILD.md`).

```bash
nvm use
npm install
npm run tauri -- dev
```

In the app, choose a DocRoot folder; it is remembered for the next start. Deleted notes and categories go to the OS trash. Notes deleted through MCP (and in the web version) go to `.notwik-trash/` in the DocRoot instead; they are not in the tree or the search, and **Menu → Trash** shows their size and lets you restore them (a taken name gets a free one), delete selected ones (checkboxes, Shift+click for a range) or empty the trash. See `CODEBASE.md` for build and test commands.

## MCP server (AI clients)

In the desktop app, open **Menu → Settings → MCP server** and enable *Run the MCP server*:

- Default endpoint: `http://127.0.0.1:7732/mcp` (Streamable HTTP, loopback only).
- **Write folder:** optional subfolder restricting where AI agents may create, edit, move, or delete documents (`"."` = the whole DocRoot; reading and searching always cover the whole DocRoot). Agents can only write into categories that have a non-empty description.
- **Access token (optional):** *Settings → MCP server → Require an access token*; clients then send `Authorization: Bearer <token>` (the settings copy the token). Off by default: any program of this computer can connect.
- **Lifecycle:** the desktop app starts `notwik-mcp` (and `notwik-semantic` when enabled) automatically while open and stops them when you close the app.

Register the server in your MCP client while `notwik` is running, for example:

```bash
# Claude Code
claude mcp add --transport http --scope user notwik http://127.0.0.1:7732/mcp
```

Or in a client `mcp_config.json`:

```json
{
  "mcpServers": {
    "notwik": {
      "url": "http://127.0.0.1:7732/mcp"
    }
  }
}
```

See [`AGENTS.md`](AGENTS.md) for a ready-to-use instruction template you can copy into your global agent rules (`~/.gemini/config/AGENTS.md`, `~/.codex/AGENTS.md`, `~/.claude/CLAUDE.md`) so the agent searches the knowledge base and maintains per-project `STATUS` / `TASK` / `PROGRESS` / `DECISIONS` documents automatically.

## Web version

The same app runs in the browser for a team (T126): one shared DocRoot on a server, sign-in through a reverse-proxy login portal (netdock-portal, RADIUS/ISE; user name and role in the `Remote-User` / `Remote-Groups` headers), settings per user. The header shows the user; its menu creates and deletes **access tokens** for the MCP server at `https://<host>/mcp` (`Authorization: Bearer <token>`, validity 30/90/365 days or none, optionally read only; a token is shown once, the menu shows its last use). Deleted notes go to `.notwik-trash/` in the DocRoot. Semantic search runs as a second container.

```bash
docker compose -f deploy/docker-compose.yml up -d --build   # no published port: the portal joins the network notwik_default
```

The portal side is `nginx/conf.d/notwik.conf` in netdock-portal (`/mcp` without portal login, `/api/events` unbuffered) plus `notwik` in its `PORTAL_SERVICES`. Locally without the portal: build with `npm run build:web -w @notwik/app && npm run build -w @notwik/web`, then `NOTWIK_DOCROOT=<dir> NOTWIK_DATA=<dir> NOTWIK_DEV_USER=<name> node packages/web/dist/notwik-web.mjs` (port 8080). The server must never be reachable other than through the portal: it trusts `Remote-User`. `NOTWIK_HEADER_THEME` (in `deploy/.env` for compose) sets the colours of the header and its user menu for all users: `app` (default) follows the app theme, `custom` uses the netdock-portal colours.
