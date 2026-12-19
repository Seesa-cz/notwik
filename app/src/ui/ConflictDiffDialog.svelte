<!-- Side-by-side comparison of rendered note content, formatting and properties on an external-edit conflict (T127, D61). -->
<script lang="ts">
  import {
    blockAliases, codeLanguageLabel, diffNoteContent, isRemoteUrl, noteStem, resolveHref,
    type BlockDiff, type BlockView, type ConflictVersions, type DiffSpan, type FormatChangeKind,
    type PropertyDiffField, type TableCellView, type TableRowDiff,
  } from '@notwik/core';
  import { t } from '../i18n';

  let {
    versions,
    docRootUrl,
    onSaveCopy,
    onOverwrite,
    onDiscard,
    onClose,
  }: {
    versions: ConflictVersions;
    docRootUrl: string;
    onSaveCopy: () => void;
    onOverwrite: () => void;
    onDiscard: () => void;
    onClose: () => void;
  } = $props();

  const diff = $derived(diffNoteContent(versions.disk, versions.local));
  let changesOnly = $state(true);

  type DisplayItem =
    | { kind: 'block'; index: number; block: BlockDiff }
    | { kind: 'collapsed'; count: number };

  const items = $derived.by<DisplayItem[]>(() => {
    const out: DisplayItem[] = [];
    let skipped = 0;
    const flush = () => {
      if (skipped > 0) {
        out.push({ kind: 'collapsed', count: skipped });
        skipped = 0;
      }
    };
    diff.blocks.forEach((block, index) => {
      if (changesOnly && !diff.identical && block.status === 'same') {
        skipped++;
      } else {
        flush();
        out.push({ kind: 'block', index, block });
      }
    });
    flush();
    return out;
  });

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
  }

  function propertyLabel(field: PropertyDiffField): string {
    switch (field) {
      case 'title': return t.comparePropertyTitle;
      case 'tags': return t.tags;
      case 'status': return t.noteStatus;
      case 'author': return t.author;
    }
  }

  function formatSummary(changes?: FormatChangeKind[]): string {
    if (!changes?.length) return '';
    return changes.map((c) => t.compareFormatNames[c]).join(', ');
  }

  function resolveImageSrc(src: string): string | null {
    if (!src || isRemoteUrl(src) || /^data:/i.test(src) === false && /^[a-z][a-z0-9+.-]*:/i.test(src)) {
      return /^data:image\//i.test(src) ? src : null;
    }
    if (/^data:image\//i.test(src)) return src;
    const resolved = resolveHref(versions.path, src);
    if (!resolved) return null;
    const base = docRootUrl.endsWith('/') ? docRootUrl : `${docRootUrl}/`;
    return `${base}${resolved.path.split('/').map(encodeURIComponent).join('/')}`;
  }

  function blockBoxStyle(view: BlockView): string {
    const parts: string[] = [];
    if (view.depth) parts.push(`margin-left:${view.depth * 18}px`);
    if (view.callout) {
      const p = blockAliases[view.callout];
      parts.push(
        `background:var(--nw-palette-${p}-bg)`,
        `color:var(--nw-palette-${p}-on)`,
        `border-left:4px solid var(--nw-palette-${p})`,
        'padding:6px 10px',
        'border-radius:4px',
      );
    } else {
      if (view.bg) {
        parts.push(
          `background:var(--nw-palette-${view.bg}-bg)`,
          `color:var(--nw-palette-${view.bg}-on)`,
          'padding:4px 8px',
          'border-radius:4px',
        );
      }
      if (view.color) parts.push(`color:var(--nw-palette-${view.color})`);
    }
    return parts.join(';');
  }

  function spanToneStyle(span: DiffSpan): string {
    const m = span.token.marks;
    const parts: string[] = [];
    if (m.bg) {
      parts.push(`background-color:var(--nw-palette-${m.bg}-bg)`, `color:var(--nw-palette-${m.bg}-on)`, 'padding:0 2px', 'border-radius:3px');
    }
    if (m.color) parts.push(`color:var(--nw-palette-${m.color})`);
    if (m.bold) parts.push('font-weight:700');
    if (m.italic) parts.push('font-style:italic');
    const deco: string[] = [];
    if (m.underline || m.link !== undefined) deco.push('underline');
    if (m.strike) deco.push('line-through');
    if (deco.length) parts.push(`text-decoration:${deco.join(' ')}`);
    if (m.link !== undefined && !m.color) parts.push('color:var(--nw-link)');
    return parts.join(';');
  }

  function cellStyle(cell: TableCellView): string {
    const parts: string[] = [];
    if (cell.bg) parts.push(`background-color:var(--nw-palette-${cell.bg}-bg)`, `color:var(--nw-palette-${cell.bg}-on)`);
    if (cell.color) parts.push(`color:var(--nw-palette-${cell.color})`);
    return parts.join(';');
  }
</script>

{#snippet renderSpan(span: DiffSpan)}
  {@const tok = span.token}
  {@const style = spanToneStyle(span)}
  {@const fmtTitle = span.formatChanges?.length ? `${t.compareLegendFormat}: ${formatSummary(span.formatChanges)}` : tok.marks.link ? tok.marks.link : undefined}
  {#if tok.kind === 'space'}
    {' '}
  {:else if tok.kind === 'br'}
    <br />
  {:else}
    <span
      class="tok"
      class:diff-add={span.status === 'added'}
      class:diff-del={span.status === 'removed'}
      class:diff-fmt={span.status === 'formatted'}
      class:tok-code={!!tok.marks.code}
      class:tok-sub={!!tok.marks.sub}
      class:tok-sup={!!tok.marks.sup}
      {style}
      title={fmtTitle}>
      {#if tok.kind === 'img' && tok.img}
        {@const imgUrl = resolveImageSrc(tok.img.src)}
        {#if imgUrl}
          <img class="inline-img" src={imgUrl} alt={tok.img.alt} />
        {:else}
          <span class="media-chip">{tok.text}</span>
        {/if}
      {:else if tok.kind === 'svg'}
        <span class="media-chip">{tok.text}</span>
      {:else}
        {tok.text}
      {/if}
    </span>
  {/if}
{/snippet}

{#snippet renderSpans(spans: DiffSpan[] | undefined)}
  {#if spans}
    {#each spans as span, idx (idx)}{@render renderSpan(span)}{/each}
  {/if}
{/snippet}

{#snippet renderBlock(view: BlockView)}
  <div class="rendered-block kind-{view.kind}" style={blockBoxStyle(view)}>
    {#if view.kind === 'code'}
      <div class="code-box">
        <div class="code-head">{view.codeLanguage && view.codeLanguage !== 'plaintext' ? codeLanguageLabel(view.codeLanguage) : t.plainText}</div>
        <pre><code>{#each view.codeLines ?? [] as line, idx (idx)}<span class="code-line" class:line-add={line.status === 'added'} class:line-del={line.status === 'removed'}><span class="line-mark" aria-hidden="true">{line.status === 'added' ? '+' : line.status === 'removed' ? '−' : ' '}</span>{line.text}{'\n'}</span>{/each}</code></pre>
      </div>
    {:else if view.kind === 'hr'}
      <hr />
    {:else if view.kind === 'svg'}
      <span class="media-chip">[SVG: {view.svgText ?? 'SVG'}]</span>
    {:else if view.kind === 'check-item'}
      <div class="list-line">
        <input type="checkbox" checked={!!view.checked} disabled tabindex="-1" />
        <div>{@render renderSpans(view.spans)}</div>
      </div>
    {:else if view.kind === 'ul-item'}
      <div class="list-line"><span class="bullet" aria-hidden="true">•</span><div>{@render renderSpans(view.spans)}</div></div>
    {:else if view.kind === 'ol-item'}
      <div class="list-line"><span class="bullet" aria-hidden="true">1.</span><div>{@render renderSpans(view.spans)}</div></div>
    {:else if view.kind === 'blockquote'}
      <blockquote>{@render renderSpans(view.spans)}</blockquote>
    {:else if view.kind === 'h1'}
      <h1>{@render renderSpans(view.spans)}</h1>
    {:else if view.kind === 'h2'}
      <h2>{@render renderSpans(view.spans)}</h2>
    {:else if view.kind === 'h3'}
      <h3>{@render renderSpans(view.spans)}</h3>
    {:else if view.kind === 'h4' || view.kind === 'h5' || view.kind === 'h6'}
      <h4>{@render renderSpans(view.spans)}</h4>
    {:else}
      <p>{@render renderSpans(view.spans)}</p>
    {/if}
  </div>
{/snippet}

{#snippet renderTableSide(rows: TableRowDiff[], side: 'disk' | 'local')}
  <table class="diff-table">
    <tbody>
      {#each rows as row, rIdx (rIdx)}
        {@const cells = side === 'disk' ? row.diskCells : row.localCells}
        {#if cells.length}
          <tr class:row-add={side === 'local' && row.status === 'added'} class:row-del={side === 'disk' && row.status === 'removed'}>
            {#each cells as cell, cIdx (cIdx)}
              {#if cell.header}
                <th colspan={cell.colspan} rowspan={cell.rowspan} class:cell-changed={cell.changed} style={cellStyle(cell)}
                  title={cell.formatChanges.length ? `${t.compareLegendFormat}: ${formatSummary(cell.formatChanges)}` : undefined}>
                  {@render renderSpans(cell.spans)}
                </th>
              {:else}
                <td colspan={cell.colspan} rowspan={cell.rowspan} class:cell-changed={cell.changed} style={cellStyle(cell)}
                  title={cell.formatChanges.length ? `${t.compareLegendFormat}: ${formatSummary(cell.formatChanges)}` : undefined}>
                  {@render renderSpans(cell.spans)}
                </td>
              {/if}
            {/each}
          </tr>
        {/if}
      {/each}
    </tbody>
  </table>
{/snippet}

<dialog use:show aria-label={t.compareTitle(noteStem(versions.path))} oncancel={(e) => { e.preventDefault(); onClose(); }}>
  <header class="top">
    <div class="title-row">
      <h2>{t.compareTitle(noteStem(versions.path))}</h2>
      <span class="summary-badge">{t.compareChangedCount(diff.changedCount)}</span>
    </div>
    <div class="controls-row">
      <div class="legend" aria-hidden="true">
        <span class="leg-item"><span class="tok diff-del">abc</span> {t.compareLegendRemoved}</span>
        <span class="leg-item"><span class="tok diff-add">abc</span> {t.compareLegendAdded}</span>
        <span class="leg-item"><span class="tok diff-fmt">abc</span> {t.compareLegendFormat}</span>
      </div>
      {#if !diff.identical && diff.blocks.some((b) => b.status === 'same')}
        <label class="toggle">
          <input type="checkbox" bind:checked={changesOnly} />
          <span>{t.compareChangesOnly}</span>
        </label>
      {/if}
    </div>
  </header>

  <div class="col-heads">
    <div class="col-head">
      <strong>{t.compareDiskVersion}</strong>
      {#if versions.disk.properties.modified || versions.disk.properties.author}
        <small>{[versions.disk.properties.author, versions.disk.properties.modified].filter(Boolean).join(' · ')}</small>
      {/if}
    </div>
    <div class="col-head">
      <strong>{t.compareMyVersion}</strong>
      {#if versions.local.properties.author}
        <small>{versions.local.properties.author}</small>
      {/if}
    </div>
  </div>

  <div class="body">
    {#if diff.identical}
      <div class="identical" data-testid="diff-identical">{t.compareIdentical}</div>
    {/if}

    {#if diff.properties.length}
      <section class="props-diff" data-testid="diff-properties" aria-label={t.properties}>
        {#each diff.properties as prop (prop.field)}
          <div class="prop-row">
            <div class="prop-cell">
              <span class="prop-label">{propertyLabel(prop.field)}:</span>
              <span class="tok diff-del">{prop.disk || '—'}</span>
            </div>
            <div class="prop-cell">
              <span class="prop-label">{propertyLabel(prop.field)}:</span>
              <span class="tok diff-add">{prop.local || '—'}</span>
            </div>
          </div>
        {/each}
      </section>
    {/if}

    {#each items as item, idx (item.kind === 'block' ? `b:${item.index}` : `c:${idx}`)}
      {#if item.kind === 'collapsed'}
        <button type="button" class="collapsed-bar" onclick={() => (changesOnly = false)}>
          {t.compareHiddenSame(item.count)}
        </button>
      {:else}
        {@const b = item.block}
        <div class="diff-row status-{b.status}" data-testid="diff-row">
          {#if b.formatChanges.length}
            <div class="fmt-bar">
              <span class="fmt-pill">{t.compareLegendFormat}: {formatSummary(b.formatChanges)}</span>
            </div>
          {/if}
          <div class="pane disk" class:empty={!b.disk && !b.tableRows?.some((r) => r.diskCells.length)} data-testid="diff-disk">
            {#if b.tableRows}
              {#if b.tableRows.some((r) => r.diskCells.length)}
                {@render renderTableSide(b.tableRows, 'disk')}
              {/if}
            {:else if b.disk}
              {@render renderBlock(b.disk)}
            {/if}
          </div>
          <div class="pane local" class:empty={!b.local && !b.tableRows?.some((r) => r.localCells.length)} data-testid="diff-local">
            {#if b.tableRows}
              {#if b.tableRows.some((r) => r.localCells.length)}
                {@render renderTableSide(b.tableRows, 'local')}
              {/if}
            {:else if b.local}
              {@render renderBlock(b.local)}
            {/if}
          </div>
        </div>
      {/if}
    {/each}
  </div>

  <footer class="footer">
    <button type="button" class="nw-btn" onclick={onClose}>{t.close}</button>
    <div class="resolve-actions">
      <button type="button" class="nw-btn" onclick={onDiscard}>{t.discard}</button>
      <button type="button" class="nw-btn" onclick={onOverwrite}>{t.overwrite}</button>
      <button type="button" class="nw-btn nw-btn-primary" onclick={onSaveCopy}>{t.saveCopy}</button>
    </div>
  </footer>
</dialog>

<style>
  dialog {
    display: flex; flex-direction: column; box-sizing: border-box;
    width: min(1080px, 95vw); height: min(760px, 90vh); padding: 0;
    border: 1px solid var(--nw-border-strong); border-radius: var(--nw-radius-lg);
    background: var(--nw-background); color: var(--nw-text);
  }

  .top {
    padding: 12px 16px 10px; border-bottom: 1px solid var(--nw-border);
    background: var(--nw-panel-background);
  }
  .title-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
  .title-row h2 { margin: 0; font-size: 16px; }
  .summary-badge {
    padding: 2px 9px; border-radius: 99px; font-size: 12px; font-weight: 600;
    background: var(--nw-header-background); color: var(--nw-text);
  }
  .controls-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; font-size: 12.5px; }
  .legend { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; color: var(--nw-text-muted); }
  .leg-item { display: inline-flex; align-items: center; gap: 5px; }
  .toggle { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none; }
  .toggle input { width: auto; margin: 0; cursor: pointer; }

  .col-heads {
    display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1px solid var(--nw-border);
    background: var(--nw-muted-background); font-size: 12.5px;
  }
  .col-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px; padding: 7px 14px; }
  .col-head:first-child { border-right: 1px solid var(--nw-border); }
  .col-head small { color: var(--nw-text-subtle); font-size: 11.5px; }

  .body { flex: 1; overflow: auto; padding: 10px 14px; display: flex; flex-direction: column; gap: 8px; }

  .identical {
    padding: 12px 14px; border-radius: var(--nw-radius-md);
    border: 1px solid var(--nw-border); background: var(--nw-panel-background);
    color: var(--nw-text-muted); font-size: 13px;
  }

  .props-diff {
    display: flex; flex-direction: column; gap: 4px;
    border: 1px solid var(--nw-border); border-radius: var(--nw-radius-md); overflow: hidden;
  }
  .prop-row { display: grid; grid-template-columns: 1fr 1fr; background: var(--nw-panel-background); font-size: 12.5px; }
  .prop-row + .prop-row { border-top: 1px solid var(--nw-border-light); }
  .prop-cell { padding: 6px 12px; display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; }
  .prop-cell:first-child { border-right: 1px solid var(--nw-border); }
  .prop-label { font-weight: 600; color: var(--nw-text-muted); }

  .collapsed-bar {
    width: 100%; padding: 5px 10px; border: 1px dashed var(--nw-border); border-radius: var(--nw-radius-md);
    background: var(--nw-panel-background); color: var(--nw-text-subtle); font: inherit; font-size: 12px;
    text-align: center; cursor: pointer;
  }
  .collapsed-bar:hover { background: var(--nw-hover); color: var(--nw-text); }

  .diff-row {
    display: grid; grid-template-columns: 1fr 1fr;
    border: 1px solid var(--nw-border-light); border-radius: var(--nw-radius-md); overflow: hidden;
  }
  .diff-row.status-modified, .diff-row.status-added, .diff-row.status-removed { border-color: var(--nw-border); }
  .fmt-bar {
    grid-column: 1 / -1; padding: 3px 10px; border-bottom: 1px solid var(--nw-border-light);
    background: var(--nw-muted-background); font-size: 11.5px;
  }
  .fmt-pill { font-weight: 600; color: var(--nw-accent); }

  .pane { padding: 8px 12px; min-width: 0; overflow-x: auto; }
  .pane.disk { border-right: 1px solid var(--nw-border-light); }
  .pane.empty { background: var(--nw-panel-background); }
  .status-removed .pane.disk { background: color-mix(in srgb, var(--nw-palette-red-bg) 45%, var(--nw-background)); }
  .status-added .pane.local { background: color-mix(in srgb, var(--nw-palette-green-bg) 45%, var(--nw-background)); }

  .rendered-block p { margin: 0; line-height: 1.5; }
  .rendered-block h1 { margin: 0; font-size: 1.35em; line-height: 1.3; }
  .rendered-block h2 { margin: 0; font-size: 1.2em; line-height: 1.3; }
  .rendered-block h3 { margin: 0; font-size: 1.08em; line-height: 1.35; }
  .rendered-block h4 { margin: 0; font-size: 1em; line-height: 1.4; }
  .rendered-block blockquote { margin: 0; padding-left: 10px; border-left: 3px solid var(--nw-border-strong); color: var(--nw-text-muted); }
  .rendered-block hr { border: 0; border-top: 1px solid var(--nw-border); margin: 6px 0; }

  .list-line { display: flex; align-items: baseline; gap: 7px; line-height: 1.5; }
  .list-line input[type='checkbox'] { width: auto; margin: 0; transform: translateY(1px); }
  .bullet { color: var(--nw-text-muted); flex-shrink: 0; user-select: none; }

  .tok { border-radius: 3px; }
  .tok-code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em;
    padding: 1px 4px; border: 1px solid var(--nw-border-light); background: var(--nw-muted-background);
  }
  .tok-sub { vertical-align: sub; font-size: 0.8em; }
  .tok-sup { vertical-align: super; font-size: 0.8em; }

  .diff-del {
    background-color: var(--nw-palette-red-bg); color: var(--nw-palette-red-on);
    text-decoration: line-through; padding: 0 3px;
  }
  .diff-add {
    background-color: var(--nw-palette-green-bg); color: var(--nw-palette-green-on);
    padding: 0 3px; border-bottom: 2px solid var(--nw-palette-green);
  }
  .diff-fmt {
    outline: 1.5px dashed var(--nw-accent); outline-offset: 1px; padding: 0 2px;
  }

  .inline-img { max-width: 100%; max-height: 160px; vertical-align: middle; border-radius: 3px; }
  .media-chip {
    display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 12px;
    border: 1px solid var(--nw-border); background: var(--nw-muted-background);
  }

  .code-box { border: 1px solid var(--nw-border); border-radius: 5px; overflow: hidden; background: var(--nw-panel-background); }
  .code-head {
    padding: 3px 8px; border-bottom: 1px solid var(--nw-border-light);
    font-size: 11px; color: var(--nw-text-subtle); text-align: right;
  }
  .code-box pre { margin: 0; padding: 6px 0; overflow-x: auto; font-size: 12.5px; line-height: 1.45; }
  .code-line { display: block; padding: 0 10px 0 6px; white-space: pre; }
  .line-mark { display: inline-block; width: 14px; color: var(--nw-text-subtle); user-select: none; }
  .line-del { background-color: var(--nw-palette-red-bg); color: var(--nw-palette-red-on); }
  .line-add { background-color: var(--nw-palette-green-bg); color: var(--nw-palette-green-on); }

  .diff-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .diff-table th, .diff-table td { border: 1px solid var(--nw-border); padding: 4px 8px; text-align: left; vertical-align: top; }
  .diff-table th { background: var(--nw-muted-background); font-weight: 600; }
  .row-del td, .row-del th { background: color-mix(in srgb, var(--nw-palette-red-bg) 55%, var(--nw-background)); }
  .row-add td, .row-add th { background: color-mix(in srgb, var(--nw-palette-green-bg) 55%, var(--nw-background)); }
  .cell-changed { box-shadow: inset 0 0 0 1.5px var(--nw-accent); }

  .footer {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 16px; border-top: 1px solid var(--nw-border); background: var(--nw-panel-background);
  }
  .resolve-actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
