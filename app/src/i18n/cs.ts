// Czech UI strings (D15). All user-visible text lives here.
import { LinkUpdateError, DocRootOpError, MAX_ONEDRIVE_PATH } from '@notwik/core';
import type { ThemeWarning } from '../theme-files';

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
  create: 'Vytvořit',
  cancel: 'Zrušit',
  close: 'Zavřít',
  emptyDocRoot: 'DocRoot je prázdný.',
  noteTitle: 'Název poznámky',
  folderName: 'Název složky',
  newName: 'Nový název',
  pathHint: 'Dvojklik: přejmenovat',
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
  appearance: 'Vzhled',
  theme: 'Téma',
  openThemesFolder: 'Otevřít složku s tématy',
  openThemesFolderHint: 'Soubory témat jsou textové: řádky „klíč = #barva“. Šablona je v souboru Light.txt.',
  reloadThemes: 'Načíst znovu',
  reloadThemesHint: 'Znovu přečte složku s tématy a použité téma.',
  themeWarning: (w: ThemeWarning) => {
    switch (w.kind) {
      case 'no-equals': return `Řádek ${w.line}: chybí „=“`;
      case 'unknown-key': return `Řádek ${w.line}: neznámý klíč „${w.key}“`;
      case 'invalid-value': return `Řádek ${w.line}: „${w.key}“ nemá platnou barvu (#rgb, #rrggbb nebo #rrggbbaa)`;
      case 'duplicate-key': return `Řádek ${w.line}: klíč „${w.key}“ je v souboru víckrát`;
      case 'missing-file': return `Téma „${w.key}“ nebylo nalezeno, použito Light`;
      case 'unreadable': return `Téma „${w.key}“ nelze přečíst`;
    }
  },
  semanticSearch: 'Sémantické hledání',
  semanticEnabled: 'Hledat také podle významu (služba notwik-semantic)',
  semanticUrl: 'Adresa služby',
  semanticToken: 'Token (soubor token ve složce dat služby)',
  semanticByMeaning: 'Podle významu',
  semanticStatus: {
    off: 'Vypnuto',
    connecting: 'Připojování…',
    indexing: 'Indexování…',
    ready: 'Připraveno',
    unreachable: 'Služba není dostupná, zkontrolujte adresu, token a zda běží',
  },
  noteIndex: 'Index poznámek',
  rebuildIndex: 'Znovu sestavit index',
  rebuildIndexHint: 'Přečte znovu všechny poznámky. Dialog se zavře bez použití ostatních změn.',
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
  copyPathFs: 'Kopírovat cestu (FS)',
  copyPathDocRoot: 'Kopírovat cestu (DocRoot)',
  moveTo: 'Přesunout do…',
  copyNote: 'Kopírovat poznámku',
  pasteNote: 'Vložit poznámku',
  searchFolder: 'Hledat složku',
  docRootFolder: '(kořen DocRoot)',
  clipboardFailed: 'Cestu se nepodařilo zkopírovat do schránky.',
  copiedMissing: (path: string) => `Kopírovaná poznámka už neexistuje: ${path}`,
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
  indexing: 'Indexování poznámek',
  indexingCount: (done: number, total: number) => `${done} / ${total}`,
  searchTag: 'Hledat štítek',
  sortByName: 'Řadit podle abecedy',
  sortByCount: 'Řadit podle četnosti',
  selectedCount: (n: number) => `Vybráno: ${n}`,
  clearSelection: 'Zrušit výběr',
  apply: 'Použít',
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
      case 'too-long': return `Cesta by byla delší než ${MAX_ONEDRIVE_PATH} znaků, což OneDrive nedovolí: ${e.detail}`;
    }
  }
  return e instanceof Error ? e.message : String(e);
}
