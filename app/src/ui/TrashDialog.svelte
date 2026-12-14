<!-- The DocRoot trash in its own window (T153), opened from the App menu. -->
<script lang="ts">
  import { t } from '../i18n';
  import type { TrashActions } from '../trash-actions';
  import TrashSection from './TrashSection.svelte';

  let { trash, close }: { trash: TrashActions; close: () => void } = $props();

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

<dialog use:show aria-label={t.trash} oncancel={(e) => { e.preventDefault(); close(); }}>
  <h2>{t.trash}</h2>
  <TrashSection {trash} />
  <div class="actions">
    <button type="button" class="nw-btn" onclick={close}>{t.close}</button>
  </div>
</dialog>

<style>
  dialog { border: 1px solid var(--nw-border-strong); border-radius: 6px; padding: 16px; width: min(760px, 92vw); max-height: 86vh; box-sizing: border-box; }
  h2 { margin: 0 0 12px; font-size: 16px; }
  .actions { display: flex; justify-content: flex-end; margin-top: 16px; }
</style>
