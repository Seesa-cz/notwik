// Dialogs and the context menu of the main window: what is open, and promises that resolve with the user's answer.
import type { ConflictVersions, IndexedNote } from '@notwik/core';
import type { MenuItem, UnsavedChoice, UnsavedQuestion } from './ui/types';

export interface Question {
  message: string;
  value?: string;
  multiline?: boolean;
  detailLabel?: string;
  detailValue?: string;
  confirmLabel: string;
  check?: (value: string) => string | null;
  done: (result: string | null, detail?: string) => void;
}

export class Dialogs {
  question = $state.raw<Question | null>(null);
  unsaved = $state.raw<UnsavedQuestion | null>(null);
  linkChoice = $state.raw<{ notes: IndexedNote[]; done: (note: IndexedNote | null) => void } | null>(null);
  folderChoice = $state.raw<{ folders: string[]; title: string; done: (folder: string | null) => void } | null>(null);
  menu = $state.raw<{ x: number; y: number; items: MenuItem[] } | null>(null);
  settingsOpen = $state(false);
  tagDialogOpen = $state(false);
  trashOpen = $state(false);
  aboutOpen = $state(false);
  quickOpen = $state(false);
  conflictDiff = $state.raw<ConflictVersions | null>(null);

  /** While any of them is open, the window shortcuts do nothing. */
  get anyOpen(): boolean {
    return !!(this.question || this.linkChoice || this.folderChoice || this.menu || this.settingsOpen || this.tagDialogOpen || this.trashOpen || this.aboutOpen || this.quickOpen || this.unsaved || this.conflictDiff);
  }

  ask(q: Omit<Question, 'done' | 'detailLabel' | 'detailValue'>): Promise<string | null> {
    return new Promise((resolve) => {
      this.question = { ...q, done: (result) => { this.question = null; resolve(result); } };
    });
  }

  askWithDetail(q: Omit<Question, 'done' | 'multiline'> & { detailLabel: string }): Promise<{ value: string; detail: string } | null> {
    return new Promise((resolve) => {
      this.question = { ...q, done: (result, detail = '') => { this.question = null; resolve(result === null ? null : { value: result, detail }); } };
    });
  }

  askUnsaved(files: string[], saveLabel: string, canDiscard: boolean): Promise<UnsavedChoice> {
    return new Promise((resolve) => {
      this.unsaved = { files, saveLabel, canDiscard, done: (choice) => { this.unsaved = null; resolve(choice); } };
    });
  }

  pickNote(notes: IndexedNote[]): Promise<IndexedNote | null> {
    return new Promise((resolve) => {
      this.linkChoice = { notes, done: (note) => { this.linkChoice = null; resolve(note); } };
    });
  }

  pickFolder(folders: string[], title: string): Promise<string | null> {
    return new Promise((resolve) => {
      this.folderChoice = { folders, title, done: (choice) => { this.folderChoice = null; resolve(choice); } };
    });
  }
}
