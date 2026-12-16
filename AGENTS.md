# AI Agent Guidelines — Knowledge Base & Project Dev History

> Ready-to-use `AGENTS.md` template for coding agents (copy or symlink into your global agent config such as `~/.gemini/config/AGENTS.md`, `~/.codex/AGENTS.md`, or `~/.claude/CLAUDE.md`, and adapt autonomy rules or language preferences to your workflow).

A knowledge base MCP server (`notwik` or `mimir`) is connected. Access the knowledge base **exclusively through its MCP tools** — never search, read, or edit its backing files on disk. Follow the server's own MCP `instructions` and tool schemas for exact tool names and document format (rich HTML documents in `notwik`, Markdown notes in `mimir`).

## 1. Consult the Knowledge Base First
- Before investigating non-trivial bugs, architecture questions, infrastructure/setup details, or domain APIs, search the knowledge base first.
- Prefer hybrid/semantic search (when enabled) for conceptual questions; use fulltext/keyword search for exact identifiers, error strings, or categories excluded from semantic search.
- Search results only show snippets — read the relevant document (using line offset/limit pagination on long documents) before acting on it.

## 2. Categories & Knowledge Documents
- Documents are organized into hierarchical **categories**, each carrying a description of what belongs in it.
- Before creating or moving a document:
  1. List existing categories and their descriptions to pick the right category. Never write into an undescribed category — create or describe the category via the MCP category tool first when a new category is needed.
  2. Search existing documents and tags — update an existing document rather than creating duplicates, and reuse established tags.
- Write self-contained, structured documents (headings, tables, callout blocks where helpful) in the language used by the user or surrounding category:
  - `projects/<slug>` — architecture, operational docs, and specifics of one named project.
  - `solutions` — concrete problem, root cause, and verified resolution or reusable pattern.
  - `reference` — factual specs, configurations, endpoints, hardware/network inventories.
- Ask the user before saving new general `solutions` or `reference` documents unless explicitly asked to document a topic.

## 3. Automatic Per-Project Development History (`projects/<slug>/dev`)
For **every** software project you work on, maintain its development history in the knowledge base under `projects/<slug>/dev` (`<slug>` = lowercase project directory name) using the four standard documents (`STATUS`, `TASK`, `PROGRESS`, `DECISIONS`) — never duplicate these files inside the code repository:
1. **Session start:** Read `STATUS` and open items in `TASK` for the current project `<slug>` to restore context before planning changes.
2. **Task tracking (`*dev_task`):** Register non-trivial work as a task (`T<n>`) with clear acceptance criteria. Switch state to `~` when starting work, `x` once verified complete, `!` (with reason) if blocked, or `-` (with reason/decision) if cancelled.
3. **Design decisions (`*dev_decision`):** Record non-obvious architectural or behaviour choices (`D<n>`), including rejected alternatives and why they were rejected.
4. **Progress & snapshot (`*dev_log` + `STATUS`):** After completing a task or commit, append a concise entry via `*dev_log` (linking `T<n>`, touched files/commit hash, and any `D<n>`) and update `STATUS` so it reflects the current state, active blockers, and next step (keep `STATUS` a concise snapshot, not a changelog).
