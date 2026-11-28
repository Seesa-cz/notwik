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

## Setup / usage

Requires Node 26 and Rust; on Linux also the Tauri system packages (`libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libxdo-dev`).

```bash
nvm use
npm install
npm run tauri -- dev
```

In the app, choose a DocRoot folder; it is remembered for the next start. Deleted notes and folders go to the OS trash. See `CODEBASE.md` for build and test commands.
