<!-- Warning about unsaved notes: save, throw the changes away (when offered) or cancel. -->
<script lang="ts">
  import type { UnsavedChoice, UnsavedQuestion } from './types';
  import { t } from '../i18n';

  let { files, saveLabel, canDiscard, done }: UnsavedQuestion = $props();

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>('button[type=submit]')?.focus();
  }
</script>

<dialog use:show aria-label={t.unsavedTitle} oncancel={(e) => { e.preventDefault(); done('cancel'); }}>
  <form onsubmit={(e) => { e.preventDefault(); done('save'); }}>
    <p>{t.unsavedTitle}:</p>
    <ul>
      {#each files as file (file)}<li>{file}</li>{/each}
    </ul>
    <div>
      <button type="button" class="nw-btn" onclick={() => done('cancel')}>{t.cancel}</button>
      {#if canDiscard}<button type="button" class="nw-btn" onclick={() => done('discard')}>{t.dontSave}</button>{/if}
      <button type="submit" class="nw-btn nw-btn-primary">{saveLabel}</button>
    </div>
  </form>
</dialog>

<style>
  dialog { border: 1px solid var(--nw-border-strong); border-radius: 6px; padding: 16px; min-width: 360px; max-width: 520px; }
  p { margin: 0; }
  ul { max-height: 200px; overflow: auto; }
  div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
