<!-- Modal prompt (with `value`) or confirmation (without); window.prompt is not reliable in webviews. -->
<script lang="ts">
  import { t } from '../i18n';

  let { message, value, multiline, detailLabel, detailValue, confirmLabel, check, done }: {
    message: string;
    value?: string;
    /** A text area instead of a one-line field. */
    multiline?: boolean;
    /** Optional secondary text area shown below the primary input (e.g. category description). */
    detailLabel?: string;
    detailValue?: string;
    confirmLabel: string;
    /** Why the value cannot be used, or null; the dialog stays open and shows the reason. */
    check?: (value: string) => string | null;
    /** null = cancelled. */
    done: (result: string | null, detail?: string) => void;
  } = $props();

  // The dialog is recreated for every question, so the initial value is enough.
  // svelte-ignore state_referenced_locally
  let text = $state(value ?? '');
  // svelte-ignore state_referenced_locally
  let detail = $state(detailValue ?? '');
  let problem = $state<string | null>(null);

  function submit(e: SubmitEvent) {
    e.preventDefault();
    problem = check?.(text) ?? null;
    if (!problem) done(text, detail);
  }

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
    dialog.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')?.[multiline ? 'focus' : 'select']();
  }
</script>

<dialog use:show oncancel={(e) => { e.preventDefault(); done(null); }}>
  <form onsubmit={submit}>
    <label>
      <span>{message}</span>
      {#if value !== undefined && multiline}<textarea class="nw-input" rows="8" bind:value={text} oninput={() => (problem = null)}></textarea>
      {:else if value !== undefined}<input class="nw-input" type="text" bind:value={text} oninput={() => (problem = null)} />{/if}
    </label>
    {#if detailLabel}
      <label class="detail">
        <span>{detailLabel}</span>
        <textarea class="nw-input" rows="4" bind:value={detail}></textarea>
      </label>
    {/if}
    {#if problem}<p role="alert">{problem}</p>{/if}
    <div>
      <button type="button" class="nw-btn" onclick={() => done(null)}>{t.cancel}</button>
      <button type="submit" class="nw-btn nw-btn-primary">{confirmLabel}</button>
    </div>
  </form>
</dialog>

<style>
  dialog { border: 1px solid var(--nw-border-strong); border-radius: 6px; padding: 16px; min-width: 320px; max-width: 480px; }
  label { display: block; }
  label.detail { margin-top: 12px; }
  label span { display: block; margin-bottom: 8px; }
  input, textarea { width: 100%; box-sizing: border-box; padding: 4px 6px; font: inherit; }
  p { margin: 8px 0 0; color: var(--nw-error); }
  div { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
