<!-- Modal prompt (with `value`) or confirmation (without); window.prompt is not reliable in webviews. -->
<script lang="ts">
  import { t } from '../i18n/cs';

  let { message, value, confirmLabel, done }: {
    message: string;
    value?: string;
    confirmLabel: string;
    /** null = cancelled. */
    done: (result: string | null) => void;
  } = $props();

  // The dialog is recreated for every question, so the initial value is enough.
  // svelte-ignore state_referenced_locally
  let text = $state(value ?? '');

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
    dialog.querySelector('input')?.select();
  }
</script>

<dialog use:show oncancel={(e) => { e.preventDefault(); done(null); }}>
  <form onsubmit={(e) => { e.preventDefault(); done(text); }}>
    <label>
      <span>{message}</span>
      {#if value !== undefined}<input type="text" bind:value={text} />{/if}
    </label>
    <div>
      <button type="button" onclick={() => done(null)}>{t.cancel}</button>
      <button type="submit">{confirmLabel}</button>
    </div>
  </form>
</dialog>

<style>
  dialog { border: 1px solid #bbb; border-radius: 6px; padding: 16px; min-width: 320px; max-width: 480px; }
  label span { display: block; margin-bottom: 8px; }
  input { width: 100%; box-sizing: border-box; padding: 4px 6px; font: inherit; }
  div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
