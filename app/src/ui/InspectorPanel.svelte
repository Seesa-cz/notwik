<!-- Collapsible right Inspector panel: holds note Properties and Links & Attachments. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import X from '@lucide/svelte/icons/x';
  import { t } from '../i18n';

  let { title, onClose, children }: {
    title: string;
    onClose: () => void;
    children: Snippet;
  } = $props();
</script>

<aside class="inspector" aria-label={t.inspector}>
  <div class="inspector-head">
    <div class="head-text">
      <span class="head-label">{t.inspector}</span>
      <strong class="head-title" {title}>{title}</strong>
    </div>
    <button type="button" class="nw-btn-icon" aria-label={t.hideInspector} title={t.hideInspector} onclick={onClose}>
      <X size={15} />
    </button>
  </div>
  <div class="inspector-body">
    {@render children()}
  </div>
</aside>

<style>
  .inspector {
    display: flex; flex-direction: column; width: 280px; flex-shrink: 0; min-height: 0;
    border-left: 1px solid var(--nw-border);
    background: var(--nw-panel-background);
  }
  .inspector-head {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 8px 10px; border-bottom: 1px solid var(--nw-border);
    flex-shrink: 0;
  }
  .head-text { display: flex; flex-direction: column; min-width: 0; }
  .head-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--nw-text-subtle); }
  .head-title { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .inspector-body { flex: 1; overflow-y: auto; display: flex; flex-direction: column; }

  @media (max-width: 1024px) {
    .inspector {
      position: fixed; top: 36px; right: 0; bottom: 0; z-index: 40;
      box-shadow: -6px 0 24px var(--nw-shadow);
    }
  }
</style>
