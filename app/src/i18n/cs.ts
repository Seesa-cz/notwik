// Czech UI strings (D15). All user-visible text lives here.
import { LinkUpdateError, DocRootOpError } from '@notwik/core';

export const t = {
  chooseDocRoot: 'Vybrat DocRoot…',
  noDocRoot: 'Vyberte složku, ve které budou poznámky.',
  noNote: 'Vyberte poznámku ve stromu nebo vytvořte novou.',
  docRootUnavailable: (path: string) => `Poslední DocRoot nelze otevřít: ${path}`,
  newNote: 'Nová poznámka',
  newFolder: 'Nová složka',
  rename: 'Přejmenovat',
  delete: 'Smazat',
  fileActions: 'Akce se soubory',
  expandAll: 'Rozbalit vše',
  collapseAll: 'Sbalit vše',
  save: 'Uložit (Ctrl+S)',
  unsaved: 'neuloženo',
  saved: 'uloženo',
  ok: 'OK',
  cancel: 'Zrušit',
  close: 'Zavřít',
  emptyDocRoot: 'DocRoot je prázdný.',
  noteTitle: 'Název poznámky',
  folderName: 'Název složky',
  newName: 'Nový název',
  untitled: 'Bez názvu',
  confirmDeleteNote: (name: string, assets: boolean) =>
    `Přesunout poznámku „${name}“${assets ? ' i se složkou příloh' : ''} do koše?`,
  orphans: (n: number) => `Nepoužité přílohy (${n})`,
  confirmDeleteFolder: (name: string, files: number) =>
    `Přesunout složku „${name}“ do koše? Počet souborů uvnitř: ${files}.`,
  conflictModified: 'Soubor byl změněn mimo aplikaci a máte neuložené změny.',
  conflictDeleted: 'Soubor byl mimo aplikaci smazán nebo přesunut a máte neuložené změny.',
  saveCopy: 'Uložit jako kopii',
  overwrite: 'Přepsat soubor mou verzí',
  restore: 'Obnovit soubor',
  discard: 'Zahodit moje změny',
  conflictCopySuffix: (stamp: string) => `(konflikt ${stamp})`,
  checklist: 'Zaškrtávací seznam',
  settings: 'Nastavení',
  appMenu: 'Nabídka',
  navigation: 'Navigace',
  showNavigation: 'Zobrazit navigaci',
  hideNavigation: 'Skrýt navigaci',
  resizeNavigation: 'Šířka navigace',
  saving: 'Ukládání',
  autosave: 'Automatické ukládání',
  autosaveDelay: 'Uložit po nečinnosti (s)',
  unsavedTitle: 'Neuložené změny',
  saveNow: 'Uložit',
  saveAll: 'Uložit vše',
  dontSave: 'Neukládat',
  saveAndContinue: 'Uložit a pokračovat',
  unsavedWillBeLost: 'Neuložené změny se ztratí.',
  openRight: 'Otevřít vpravo',
  closeSide: 'Zavřít pravý panel',
  closeThisTab: 'Zavřít záložku',
  shownRight: 'zobrazeno vpravo',
  lockScroll: 'Zamknout posun',
  openInNewTab: 'Otevřít v nové záložce',
  copyPathFs: 'Zkopírovat cestu (FS)',
  copyPathDocRoot: 'Zkopírovat cestu (DocRoot)',
  moveTo: 'Přesunout do…',
  copyNote: 'Kopírovat dokument',
  pasteNote: 'Vložit dokument',
  searchFolder: 'Hledat složku',
  docRootFolder: '(kořen DocRoot)',
  clipboardFailed: 'Cestu se nepodařilo zkopírovat do schránky.',
  copiedMissing: (path: string) => `Kopírovaný dokument už neexistuje: ${path}`,
  openNotes: 'Otevřené poznámky',
  closeTab: (title: string) => `Zavřít záložku ${title}`,
  inConflict: 'konflikt',
  properties: 'Vlastnosti',
  author: 'Autor',
  tags: 'Štítky',
  noteStatus: 'Status',
  created: 'Vytvořeno',
  modified: 'Aktualizováno',
  addTag: 'Přidat štítek',
  removeTag: (tag: string) => `Odebrat štítek ${tag}`,
  remoteBlocked: 'Vzdálený obsah poznámky je blokovaný.',
  loadRemote: 'Načíst vzdálený obsah',
  insertNoteLink: 'Odkaz na poznámku',
  searchNotes: 'Hledat poznámku',
  search: 'Hledat (Ctrl+Shift+F)',
  tagFilter: 'Filtr podle štítků',
  tagButton: (n: number) => (n ? `Štítky (${n})` : 'Štítky'),
  clearFilter: 'Zrušit filtr',
  nothingFound: 'Nic nenalezeno.',
  backlinks: (n: number) => `Odkazuje sem (${n})`,
  brokenLinks: (n: number) => `Nefunkční odkazy (${n})`,
  linkMissing: (path: string) => `Cíl odkazu neexistuje: ${path}`,
  linkNotNote: (path: string) => `Tento soubor zatím nelze otevřít: ${path}`,
  linkUnsupported: (href: string) => `Tento odkaz nelze otevřít: ${href}`,
  resolveFirst: 'Nejdřív vyřešte konflikt otevřené poznámky.',
};

const NAME_REASONS: Record<string, string> = {
  'empty name': 'Název je prázdný.',
  'forbidden character': 'Název obsahuje zakázaný znak (" * : < > ? / \\ |).',
  'leading or trailing space': 'Název nesmí začínat ani končit mezerou.',
  'trailing dot': 'Název nesmí končit tečkou.',
  'reserved Windows name': 'Tento název je vyhrazený systémem Windows.',
  'reserved OneDrive name': 'Tento název je vyhrazený službou OneDrive.',
};

export function errorText(e: unknown): string {
  if (e instanceof LinkUpdateError) return `Odkazy se nepodařilo upravit v: ${e.paths.join(', ')}`;
  if (e instanceof DocRootOpError) {
    switch (e.code) {
      case 'invalid-name': return NAME_REASONS[e.detail] ?? e.detail;
      case 'hidden-name': return 'Název nesmí začínat tečkou; složka nesmí končit na „.assets“.';
      case 'exists': return `Už existuje: ${e.detail}`;
      case 'into-itself': return 'Složku nelze přesunout do sebe sama.';
    }
  }
  return e instanceof Error ? e.message : String(e);
}
