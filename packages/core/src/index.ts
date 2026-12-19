// Public API of the notwik core module (no Tauri dependency, D1).
export { splitNote, joinNote, type NoteParts } from './note';
export { sanitizeBody } from './sanitize';
export { canonical, diffLines, diffHtml } from './normalize';
export {
  NoteFormatError, decodeEntities, escapeText, escapeAttr, readTitle, setTitle, parseTags, readTags, setTags, newNoteDocument,
  readMeta, setMeta, readProperties, isoTimestamp, type PropertyName, type NoteProperties,
} from './meta';
export {
  NOTE_EXT, ASSETS_SUFFIX, MAX_ONEDRIVE_PATH, PathError, normalizeDocRootPath, joinDocRootPath, dirname, basename,
  invalidNameReason, invalidPathReason, fileStemFromTitle, noteFileName, uniqueName, childNames, isNotePath, noteStem, assetsDirFor, remapPath, containingFolder, isMarkdownPath, isDocumentPath,
} from './paths';
export { updateText, WriteConflictError, type Storage, type StorageEntry, type StorageChange } from './storage';
export { buildTree, isHiddenName, type TreeNode } from './tree';
export { DocRootOpError, assertPathLength, copyNote, createNote, createFolder, renameEntry, renameProblem, moveEntry, removeEntry, type DocRootOpCode } from './doc-root-ops';
export { BLOCKED_PREFIX, isRemoteUrl, blockRemote, restoreRemote } from './remote';
export {
  findAnchors, findImages, isExternalHref, resolveHref, relativeHref, rewriteLinks, updateLinksAfterMove,
  LinkUpdateError, type Moves, type AnchorHref, type LinkTarget,
} from './links';
export { addAsset, imageTypeOfName, isRasterType, localizeImages, unlocalizeImages } from './assets';
export { htmlFormat, noteFormats, formatFor, type NoteFormat, type NoteInfo, type NewNoteOptions } from './note-format';
export { markdownFormat, markdownHtml, markdownMeta, splitFrontmatter } from './markdown';
export { chunkBody, CHUNK_SIZE, type Chunk } from './chunks';
export {
  NullSemanticIndex, HttpSemanticIndex, SemanticUnavailableError,
  type SemanticIndex, type SemanticNote, type SemanticHit, type SemanticMode, type SemanticSearchOptions,
} from './semantic';
export { SemanticSync, stampOf } from './semantic-sync';
export { FOLDER_META_FILE, FolderMetaError, parseFolderMeta, readFolderMeta, writeFolderMeta, semanticExcludedFolders, type FolderMeta } from './folder-meta';
export { NoteIndex } from './note-index';
export { TRASH_DIR, isTrashPath, withoutTrash, moveToTrash, listTrash, restoreFromTrash, purgeTrash, type TrashItem } from './trash';
export { inlinePaletteColors, normalizeColors, nearestPaletteName, parseCssColor, type PaletteColors, type ColorChange, type ColorNormalization } from './color-classes';
export { checkHtmlProfile, type ProfileIssue, type ProfileResult } from './html-profile';
export { paletteNames, blockAliases, lightPaletteColors, paletteThemeEntries, type PaletteName, type PaletteThemeKey } from './palette';
export { parseThemeFile, themeFileText, colorIsDark, type ParsedTheme, type ThemeFileWarning, type ThemeWarningKind } from './theme-file';
export { search, searchNotes, bodyText, fold, type IndexedNote, type SearchHit, type SearchDocument, type TagMode } from './search';
export { NoteSession, type EditorPort, type Conflict, type ConflictVersions } from './session';
export {
  diffNoteContent, diffNoteProperties,
  type NoteSnapshot, type PropertyDiffField, type PropertyDiff, type CalloutKind, type BlockKind, type FormatChangeKind,
  type InlineMarks, type InlineToken, type DiffSpan, type CodeLineDiff, type TableCellView, type TableRowDiff,
  type BlockView, type BlockDiff, type NoteContentDiff,
} from './content-diff';
export {
  DevlogError, DEV_KINDS, TASK_STATES, devDir, checkSlug, skeleton as devSkeleton, parseTasks, addTask, setTaskState, appendLog, parseDecisions, addDecision,
  setDecisionStatus, type DevKind, type TaskState, type NewDecision,
} from './devlog';
export {
  CODE_LANGUAGES, TOKEN_KINDS, MAX_HIGHLIGHT_CHARS, normalizeCodeLanguage, languageTagFromClass, codeLanguageLabel, tokenizeCode,
  type CodeLanguageId, type CodeLanguage, type TokenKind, type CodeToken,
} from './code-highlight';
