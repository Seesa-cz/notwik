// Project dev history (TASK, PROGRESS, DECISIONS) as HTML notes: the notwik form of Mimir's devlog (D55). Pure functions body HTML → body HTML.
// The line grammar of Mimir is kept in the text of plain elements, so the editor keeps the notes intact:
//   TASK       list items "[ ] T12 Description — blocked: reason → D5" (states ' ' '~' '!' 'x' '-'), nested items "AC: ..."
//   PROGRESS   per date an <h2>YYYY-MM-DD</h2> and a table Task | Summary | Implementation
//   DECISIONS  <h2>D12 — 2026-12-06 — Title  [accepted]</h2>, then paragraphs Context, Decision, a Rejected list, Consequences, Tasks

export class DevlogError extends Error {}

export const DEV_KINDS = ['STATUS', 'TASK', 'PROGRESS', 'DECISIONS'] as const;
export type DevKind = (typeof DEV_KINDS)[number];
export const TASK_STATES = [' ', '~', '!', 'x', '-'] as const;
export type TaskState = (typeof TASK_STATES)[number];

const SLUG_RE = /^[a-z0-9][a-z0-9._-]*$/;
const TASK_ID_RE = /^T\d+$/;
const DECISION_ID_RE = /^D\d+$/;
const TASK_RE = /^\[([ ~!x-])\] T(\d+)(?: (.*))?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DECISION_RE = /^D(\d+) — (\d{4}-\d{2}-\d{2}) — (.*?)\s+\[(.+)\]$/;
const STATUS_RE = /^(accepted|rejected|superseded by D\d+)$/;
// Trailing annotations of a task line, rebuilt on every state change.
const SUFFIX_RE = /(?: — (?:blocked|cancelled): .*?)?(?: → (D\d+(?:, D\d+)*))?$/;
const LIST = /^(UL|OL)$/;

export const devDir = (slug: string): string => `projects/${slug}/dev`;

export function checkSlug(slug: string): void {
  if (!SLUG_RE.test(slug)) throw new DevlogError(`Invalid project slug '${slug}': use the lowercase project directory name (${SLUG_RE.source})`);
}

const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim();
const h = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Initial body of a new dev note. */
export function skeleton(kind: DevKind, slug: string, today: string): string {
  const s = h(slug);
  if (kind === 'STATUS') {
    return `<h1>Status — ${s}</h1>\n<p><em>Updated: ${today}</em></p>\n<h2>Works</h2>\n<h2>In progress</h2>\n<h2>Blocked / open questions</h2>\n<h2>Next step</h2>\n`;
  }
  const title = { TASK: 'Tasks', PROGRESS: 'Progress', DECISIONS: 'Decisions' }[kind];
  return `<h1>${title} — ${s}</h1>\n`;
}

/** A body held as DOM; `html()` writes it back. */
class Doc {
  private template = document.createElement('template');
  constructor(body: string) { this.template.innerHTML = body; }
  get root(): DocumentFragment { return this.template.content; }
  html(): string { return this.template.innerHTML.replace(/^\n+/, '').replace(/\n*$/, '\n'); }
  el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  }
}

/** Child nodes of a list item before its nested list: the line of the item. */
function headNodes(li: Element): ChildNode[] {
  const out: ChildNode[] = [];
  for (const n of li.childNodes) {
    if (n.nodeType === 1 && LIST.test((n as Element).tagName)) break;
    out.push(n);
  }
  return out;
}

const rawHead = (li: Element): string => headNodes(li).map((n) => n.textContent ?? '').join('');
const lineOf = (li: Element): string => oneLine(rawHead(li));

function textNodesOf(nodes: ChildNode[]): Text[] {
  const out: Text[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 3) out.push(n as Text);
    else n.childNodes.forEach(walk);
  };
  nodes.forEach(walk);
  return out;
}

const appendBlock = (doc: Doc, ...nodes: Node[]): void => {
  for (const n of nodes) {
    doc.root.append(doc.root.ownerDocument.createTextNode('\n'), n);
  }
};

// ── TASK ────────────────────────────────────────────────────────────────────

function taskItems(doc: Doc): Map<string, { li: Element; state: string }> {
  const out = new Map<string, { li: Element; state: string }>();
  for (const li of doc.root.querySelectorAll('li')) {
    const m = TASK_RE.exec(lineOf(li));
    if (!m) continue;
    const id = `T${m[2]}`;
    if (out.has(id)) throw new DevlogError(`Duplicate task ID ${id}: fix the note by hand`);
    out.set(id, { li, state: m[1] });
  }
  return out;
}

/** The task IDs of a TASK body with their state. */
export function parseTasks(body: string): Map<string, string> {
  return new Map([...taskItems(new Doc(body))].map(([id, t]) => [id, t.state]));
}

const nextId = (ids: Iterable<string>): number => Math.max(0, ...[...ids].map((i) => Number(i.slice(1)))) + 1;

/** Appends a new open task (with acceptance criteria); returns the new body and the ID. */
export function addTask(body: string, description: string, ac: string[] = []): { body: string; id: string } {
  const text = oneLine(description);
  if (!text) throw new DevlogError('description is required for a new task');
  const doc = new Doc(body);
  const id = `T${nextId(taskItems(doc).keys())}`;
  const li = doc.el('li', `[ ] ${id} ${text}`);
  const criteria = ac.map(oneLine).filter(Boolean);
  if (criteria.length) {
    const ul = doc.el('ul');
    for (const c of criteria) ul.append(doc.el('li', `AC: ${c}`));
    li.append(ul);
  }
  const lists = [...doc.root.children].filter((e) => LIST.test(e.tagName));
  const list = lists[lists.length - 1];
  if (list) {
    list.append(li);
  } else {
    const ul = doc.el('ul');
    ul.append(li);
    appendBlock(doc, ul);
  }
  return { body: doc.html(), id };
}

/** Changes the state of a task and rebuilds its trailing reason and decision links. */
export function setTaskState(body: string, id: string, state: string, reason?: string, decision?: string): string {
  if (!(TASK_STATES as readonly string[]).includes(state)) throw new DevlogError(`Invalid state '${state}': use one of ${TASK_STATES.map((s) => `'${s}'`).join(', ')}`);
  if (decision !== undefined && !DECISION_ID_RE.test(decision)) throw new DevlogError(`Invalid decision ID '${decision}': expected D<number>`);
  if (reason && state !== '!' && state !== '-') throw new DevlogError("reason is only allowed for states '!' (blocked) and '-' (cancelled)");
  if (state === '!' && !reason) throw new DevlogError("state '!' (blocked) requires reason");
  if (state === '-' && !(reason || decision)) throw new DevlogError("state '-' (cancelled) requires reason or decision");
  const doc = new Doc(body);
  const task = taskItems(doc).get(id);
  if (!task) throw new DevlogError(`Task ${id} not found`);
  const { li } = task;
  const head = headNodes(li);
  const texts = textNodesOf(head);
  // Existing trailing annotations: cut them off the end of the item's own text and append the rebuilt ones.
  const raw = rawHead(li);
  const trimmed = raw.replace(/\s+$/, '');
  const rest = TASK_RE.exec(oneLine(raw))![3] ?? '';
  const oneLineSuffix = SUFFIX_RE.exec(rest)!;
  const decisions = oneLineSuffix[1] ? oneLineSuffix[1].split(', ') : [];
  const suffixAt = SUFFIX_RE.exec(trimmed)!.index;
  let cut = raw.length - suffixAt;
  for (let i = texts.length - 1; i >= 0 && cut > 0; i--) {
    const take = Math.min(cut, texts[i].data.length);
    texts[i].data = texts[i].data.slice(0, texts[i].data.length - take);
    cut -= take;
    if (texts[i].data === '') texts[i].remove();
  }
  if (decision && !decisions.includes(decision)) decisions.push(decision);
  let suffix = '';
  if (reason) suffix += ` — ${state === '!' ? 'blocked' : 'cancelled'}: ${oneLine(reason)}`;
  if (decisions.length) suffix += ` → ${decisions.join(', ')}`;
  const first = textNodesOf(headNodes(li)).find((t) => /\[[ ~!x-]\]/.test(t.data));
  if (!first) throw new DevlogError(`Task ${id} has no state marker in its text`);
  first.data = first.data.replace(/\[[ ~!x-]\]/, `[${state}]`);
  if (suffix) {
    const nested = [...li.children].find((e) => LIST.test(e.tagName));
    li.insertBefore(document.createTextNode(suffix), nested ?? null);
  }
  return doc.html();
}

// ── PROGRESS ────────────────────────────────────────────────────────────────

function progressTable(doc: Doc): HTMLTableElement {
  const table = doc.el('table');
  table.innerHTML = '<thead><tr><th>Task</th><th>Summary</th><th>Implementation</th></tr></thead><tbody></tbody>';
  return table;
}

/** Appends a row under today's date heading (a new heading and table when the last date is another day). */
export function appendLog(body: string, today: string, tasks: string[], summary: string, implementation: string): string {
  if (!tasks.length) throw new DevlogError('tasks must list at least one task ID');
  for (const t of tasks) if (!TASK_ID_RE.test(t)) throw new DevlogError(`Invalid task ID '${t}': expected T<number>`);
  if (!summary.trim() || !implementation.trim()) throw new DevlogError('summary and implementation are required');
  if (!DATE_RE.test(today)) throw new DevlogError(`Invalid date '${today}'`);
  const doc = new Doc(body);
  const row = doc.el('tr');
  for (const cell of [tasks.join(', '), oneLine(summary), oneLine(implementation)]) row.append(doc.el('td', cell));
  const headings = [...doc.root.querySelectorAll('h2')].filter((e) => DATE_RE.test(oneLine(e.textContent ?? '')));
  const last = headings[headings.length - 1];
  if (last && oneLine(last.textContent ?? '') === today) {
    let table: Element | null = last.nextElementSibling;
    while (table && table.tagName !== 'TABLE' && table.tagName !== 'H2') table = table.nextElementSibling;
    if (table?.tagName === 'TABLE') {
      (table.querySelector('tbody') ?? table.appendChild(doc.el('tbody'))).append(row);
      return doc.html();
    }
  }
  const table = progressTable(doc);
  table.querySelector('tbody')!.append(row);
  appendBlock(doc, doc.el('h2', today), table);
  return doc.html();
}

// ── DECISIONS ───────────────────────────────────────────────────────────────

function decisionHeadings(doc: Doc): Map<string, { h2: Element; status: string }> {
  const out = new Map<string, { h2: Element; status: string }>();
  for (const h2 of doc.root.querySelectorAll('h2')) {
    const m = DECISION_RE.exec(oneLine(h2.textContent ?? ''));
    if (!m) continue;
    const id = `D${m[1]}`;
    if (out.has(id)) throw new DevlogError(`Duplicate decision ID ${id}: fix the note by hand`);
    out.set(id, { h2, status: m[4] });
  }
  return out;
}

/** The decision IDs of a DECISIONS body with their status. */
export function parseDecisions(body: string): Map<string, string> {
  return new Map([...decisionHeadings(new Doc(body))].map(([id, d]) => [id, d.status]));
}

function checkStatus(status: string): void {
  if (!STATUS_RE.test(status)) throw new DevlogError(`Invalid status '${status}': use accepted, rejected or 'superseded by D<n>'`);
}

export interface NewDecision {
  title: string; context: string; decision: string; rejected?: string[]; consequences?: string; tasks?: string[]; status?: string;
}

/** Appends a decision entry; returns the new body and the ID. */
export function addDecision(body: string, today: string, d: NewDecision): { body: string; id: string } {
  const status = d.status ?? 'accepted';
  checkStatus(status);
  if (status.startsWith('superseded')) throw new DevlogError('a new decision cannot start as superseded');
  if (!(d.title.trim() && d.context.trim() && d.decision.trim())) throw new DevlogError('title, context and decision are required for a new decision');
  for (const t of d.tasks ?? []) if (!TASK_ID_RE.test(t)) throw new DevlogError(`Invalid task ID '${t}': expected T<number>`);
  const doc = new Doc(body);
  const id = `D${nextId(decisionHeadings(doc).keys())}`;
  const field = (label: string, text: string) => {
    const p = doc.el('p');
    p.append(doc.el('strong', `${label}:`), document.createTextNode(` ${oneLine(text)}`));
    return p;
  };
  const nodes: Node[] = [doc.el('h2', `${id} — ${today} — ${oneLine(d.title)}  [${status}]`), field('Context', d.context), field('Decision', d.decision)];
  const rejected = (d.rejected ?? []).map(oneLine).filter(Boolean);
  if (rejected.length) {
    const p = doc.el('p');
    p.append(doc.el('strong', 'Rejected:'));
    const ul = doc.el('ul');
    for (const r of rejected) ul.append(doc.el('li', r));
    nodes.push(p, ul);
  }
  if (d.consequences?.trim()) nodes.push(field('Consequences', d.consequences));
  if (d.tasks?.length) nodes.push(field('Tasks', d.tasks.join(', ')));
  appendBlock(doc, ...nodes);
  return { body: doc.html(), id };
}

export function setDecisionStatus(body: string, id: string, status: string): string {
  checkStatus(status);
  if (status === `superseded by ${id}`) throw new DevlogError('a decision cannot supersede itself');
  const doc = new Doc(body);
  const found = decisionHeadings(doc).get(id);
  if (!found) throw new DevlogError(`Decision ${id} not found`);
  const texts = textNodesOf([...found.h2.childNodes]);
  const last = [...texts].reverse().find((t) => /\[[^\]]+\]\s*$/.test(t.data));
  if (!last) throw new DevlogError(`Decision ${id} has no status in its heading`);
  last.data = last.data.replace(/\[[^\]]+\](\s*)$/, `[${status}]$1`);
  return doc.html();
}
