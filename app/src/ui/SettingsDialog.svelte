<!-- Application settings, one group per area; changes apply with OK. -->
<script lang="ts" module>
  export interface Autosave { enabled: boolean; seconds: number }
</script>

<script lang="ts">
  import { t } from '../i18n/cs';

  let { autosave, save, cancel }: { autosave: Autosave; save: (next: Autosave) => void; cancel: () => void } = $props();

  // The dialog is recreated on every opening, so the initial values are enough.
  // svelte-ignore state_referenced_locally
  let enabled = $state(autosave.enabled);
  // svelte-ignore state_referenced_locally
  let seconds = $state(autosave.seconds);

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

<dialog use:show aria-label={t.settings} oncancel={(e) => { e.preventDefault(); cancel(); }}>
  <!-- The number field's own limits keep the form from being sent with a value out of range. -->
  <form onsubmit={(e) => { e.preventDefault(); save({ enabled, seconds: enabled ? seconds : autosave.seconds }); }}>
    <h2>{t.settings}</h2>
    <fieldset>
      <legend>{t.saving}</legend>
      <label><input type="checkbox" bind:checked={enabled} /> {t.autosave}</label>
      <label>{t.autosaveDelay} <input type="number" min="1" max="600" step="1" required disabled={!enabled} bind:value={seconds} /></label>
    </fieldset>
    <div>
      <button type="button" onclick={cancel}>{t.cancel}</button>
      <button type="submit">{t.ok}</button>
    </div>
  </form>
</dialog>

<style>
  dialog { border: 1px solid #bbb; border-radius: 6px; padding: 16px; min-width: 360px; }
  h2 { margin: 0 0 12px; font-size: 16px; }
  fieldset { display: flex; flex-direction: column; gap: 8px; border: 1px solid #d0d4d9; border-radius: 6px; }
  input[type='number'] { width: 70px; font: inherit; }
  div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
