# CODEBASE — notwik

## Repository Structure

```
notwik/
├── README.md                         # Project goals and note format
├── CODEBASE.md                       # This map
├── .gitignore                        # Ignore rules (dev history files, node_modules, Tauri build, test output)
└── spike/
    └── editor-roundtrip/             # T3 spike: TipTap vs HugeRTE HTML round-trip (throwaway)
        ├── package.json              # Vite + Playwright scripts, editor dependencies
        ├── tsconfig.json             # Strict TS, noEmit
        ├── playwright.config.ts      # Chromium (≈ WebView2) and WebKit (≈ WebKitGTK) projects, Vite web server
        ├── index.html                # Links to both editor pages
        ├── tiptap.html               # Page hosting candidate A
        ├── hugerte.html              # Page hosting candidate B
        ├── fixtures/
        │   ├── sample-note.html      # Full note: formatting, colors, checklist, table, inline SVG, foreign HTML
        │   └── paste-fragment.html   # Pasted HTML with styles and malicious content
        ├── src/
        │   ├── note.ts               # Byte-exact split of note file into head prefix / body / suffix
        │   ├── sanitize.ts           # DOMPurify config (spec T2 §6)
        │   ├── normalize.ts          # Canonical DOM form + line diff for loss detection
        │   ├── harness.ts            # window.spike / window.spikeUtil test surface
        │   ├── tiptap-editor.ts      # TipTap setup + InlineSvg, ProtectedBlock, PreserveAttrs, plain checklist parsing
        │   └── hugerte-editor.ts     # HugeRTE setup configured to keep arbitrary HTML and SVG
        └── tests/
            └── roundtrip.spec.ts     # Acceptance criteria C1–C4, writes report/<editor>-<browser>.json
```

## Entry Points

| Command (in `spike/editor-roundtrip`) | Purpose |
|---------------------------------------|---------|
| `npm run dev` | Vite dev server; open `/tiptap.html` or `/hugerte.html` |
| `npm test` | Playwright run, all browsers |
| `npx playwright test --project=chromium` | Single browser |
| `npm run typecheck` | `tsc` strict check |

## Module Responsibilities

| Module | Responsibility |
|--------|----------------|
| `src/note.ts` | `splitNote` / `joinNote` — editor only sees body, head stays byte-exact |
| `src/sanitize.ts` | `sanitizeBody` — strip scripts, handlers, iframes; keep style/class/data-*/SVG/custom elements |
| `src/normalize.ts` | `canonical`, `diffLines`, `diffHtml` — attribute order, CSS and boolean-attr normalization |
| `src/harness.ts` | Registers the editor adapter and utilities on `window` |
| `src/tiptap-editor.ts` | Candidate A adapter |
| `src/hugerte-editor.ts` | Candidate B adapter |
| `tests/roundtrip.spec.ts` | Round-trip, idempotence, SVG / foreign HTML preservation, typed edit, paste + sanitize |

## API / Interface

| Symbol | Signature |
|--------|-----------|
| `SpikeEditor` | `{ name; getBody(): string; setBody(html): void; selectText(text): void; paste(html): void }` |
| `window.spikeUtil` | `{ sampleBody(); pasteFragment(); sanitize(html); canonical(html): string[]; diffHtml(a, b): string[] }` |

## How to Add X

| Task | Steps |
|------|-------|
| New editor candidate | Add `<name>.html` + `src/<name>-editor.ts` calling `register(...)`; add name to `EDITORS` in `tests/roundtrip.spec.ts` |
| New content case | Extend `fixtures/sample-note.html`; add a selector to `PRESERVE_SELECTORS` if it must survive verbatim |
| New browser | Add a project in `playwright.config.ts` |
