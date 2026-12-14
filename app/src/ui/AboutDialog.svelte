<!-- About the app (T168), opened from the App menu: the app icon, version and the link to the source repository. -->
<script lang="ts">
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { version } from '../../package.json';
  import { t } from '../i18n';

  let { close, report }: { close: () => void; report: (e: unknown) => void } = $props();

  const REPO = 'https://github.com/Seesa-cz/notwik';

  function show(dialog: HTMLDialogElement) {
    dialog.showModal();
    // Not on the link: a focus ring around it would look like a selection.
    dialog.querySelector('button')?.focus();
  }

  function openRepo(e: MouseEvent) {
    e.preventDefault();
    void openUrl(REPO).catch(report);
  }
</script>

<dialog use:show aria-label={t.about} oncancel={(e) => { e.preventDefault(); close(); }}>
  <img src="/favicon.svg" width="128" height="128" alt="" />
  <h2>notwik</h2>
  <p data-testid="about-version">{t.aboutVersion(version)}</p>
  <p><a href={REPO} onclick={openRepo}>{REPO}</a></p>
  <div class="actions">
    <button type="button" class="nw-btn" onclick={close}>{t.close}</button>
  </div>
</dialog>

<style>
  dialog { border: 1px solid var(--nw-border-strong); border-radius: 6px; padding: 24px; min-width: 320px; text-align: center; }
  img { display: block; margin: 0 auto 12px; }
  h2 { margin: 0 0 8px; font-size: 18px; }
  p { margin: 0 0 8px; }
  a { color: var(--nw-accent); }
  .actions { display: flex; justify-content: center; margin-top: 16px; }
</style>
