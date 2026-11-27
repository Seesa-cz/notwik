# notwik

Obsidian-inspired personal knowledge base that stores notes as **HTML** instead of Markdown.

> Status: concept / pre-development. No source code yet.

## Goals

- Notes are plain `.html` files: readable in any browser, no proprietary format.
- Rendering **and** WYSIWYG editing of:
  - common formatting (headings, bold/italic, lists, quotes, code, checklists — Markdown equivalents)
  - HTML colors (text and background)
  - tables
  - inline SVG graphics
- Links between notes, backlinks, and a graph of links / dependencies.
- Storage on **OneDrive**, accessed directly through Microsoft Graph API.
- Cross-platform: Windows and Linux first, Android later.

## Note format

```
vault/
├── Topic.html            # one note = one UTF-8 HTML file, SVG inline
├── Topic.assets/         # raster images (jpg/png/webp) of Topic.html
│   └── diagram-01.png
└── Other note.html
```

- Internal links: standard relative anchors, e.g. `<a href="Other%20note.html">Other note</a>`.
- Scripts are never executed; content is sanitized on render.

## Setup / usage

Not available yet — see `HANDOFF.md` for the planned first steps.
