import { isTauri } from "@tauri-apps/api/core";

import { commands } from "../../bindings";
import type {
  EditCommandError,
  EditFieldDto,
  EditSavedDto,
  EditValueDto,
  EpisodeEditDto,
  EpisodeEditSavedDto,
  ItemEditDto,
  TitleChoiceDto,
} from "../../bindings";
import { createSyntheticEditBackend } from "./syntheticEdit";

export type EditField = EditFieldDto;
export type EditValue = EditValueDto;
export type ItemEdit = ItemEditDto;
export type EditSaved = EditSavedDto;
export type EpisodeEdit = EpisodeEditDto;
export type EpisodeEditSaved = EpisodeEditSavedDto;
/** What a change of the title choice did: the titles that changed, for Undo. */
export type TitleChoice = TitleChoiceDto;

/** The kinds of item the detail pages edit. A season is edited through its show. */
export type EditKind = "movie" | "show" | "episode";

/** The item an edit call is about. The kind only matters to the browser fixture. */
export interface EditTarget {
  id: string;
  kind: EditKind;
}

/** A refusal from the backend: `message` is ready to show; `field` names the refused field. */
export class EditRequestError extends Error {
  readonly code: string;
  readonly field: string | null;

  constructor(code: string, message: string, field: string | null = null) {
    super(message);
    this.name = "EditRequestError";
    this.code = code;
    this.field = field;
  }
}

/** Where the detail pages edit: the database in the desktop app, a fixture in a browser. */
export interface EditBackend {
  /** Every editable field of the item with its lock key, the locked fields and the item lock. */
  load: (target: EditTarget) => Promise<ItemEdit>;
  /**
   * Saves the fields, all or nothing, and rewrites the item's NFO files. A refused value rejects
   * with an {@link EditRequestError} naming the field and saves nothing.
   */
  save: (target: EditTarget, changes: readonly EditField[]) => Promise<EditSaved>;
  /** Reads matching provider values without updating the episode or its identifiers. */
  previewEpisode: (id: string) => Promise<EditField[]>;
  /** Saves values and scrape locks together. The result records actual deltas for Undo. */
  saveEpisode: (edit: EpisodeEdit) => Promise<EpisodeEditSaved>;
  saveEpisodes: (edits: EpisodeEdit[]) => Promise<EpisodeEditSaved[]>;
  /** Locks or unlocks a field (by its lock key) against scraping. */
  setFieldLock: (target: EditTarget, lockKey: string, locked: boolean) => Promise<void>;
  /** Locks or unlocks the whole item. */
  setItemLock: (target: EditTarget, locked: boolean) => Promise<void>;
  /**
   * Uses the original title (`original`) or the localized title as the title of the movies and
   * shows, and rewrites their NFO files. Titles without another original title stay as they are.
   */
  setTitleChoice: (ids: readonly string[], original: boolean) => Promise<TitleChoice>;
  /** Uses the original title for every title whose original language Settings lists. */
  applyOriginalTitleLanguages: () => Promise<TitleChoice>;
}

type Result<T> = { status: "ok"; data: T } | { status: "error"; error: EditCommandError };

function unwrap<T>(result: Result<T>): T {
  if (result.status === "error") {
    throw new EditRequestError(result.error.code, result.error.message, result.error.field);
  }
  return result.data;
}

const tauriEditBackend: EditBackend = {
  load: async ({ id }) => unwrap(await commands.getItemEdit(id)),
  save: async ({ id }, changes) => unwrap(await commands.saveItemEdit(id, [...changes])),
  previewEpisode: async (id) => {
    const result = await commands.previewEpisodeEdit(id);
    if (result.status === "error")
      throw new EditRequestError(result.error.code, result.error.message);
    return result.data;
  },
  saveEpisode: async ({ id, changes, protect, unprotect }) =>
    unwrap(await commands.saveEpisodeEdit(id, changes, protect, unprotect)),
  saveEpisodes: async (edits) => unwrap(await commands.saveEpisodeEdits(edits)),
  setFieldLock: async ({ id }, lockKey, locked) => {
    unwrap(await commands.setFieldLock(id, lockKey, locked));
  },
  setItemLock: async ({ id }, locked) => {
    unwrap(await commands.setItemLock(id, locked));
  },
  setTitleChoice: async (ids, original) =>
    unwrap(await commands.setTitleChoice([...ids], original)),
  applyOriginalTitleLanguages: async () => unwrap(await commands.useOriginalTitleForLanguages()),
};

let override: EditBackend | null = null;
let fallback: EditBackend | null = null;

/** Replaces the backend; pass `null` to go back to the default. Used by tests. */
export function setEditBackend(backend: EditBackend | null): void {
  override = backend;
}

export function currentEditBackend(): EditBackend {
  if (override !== null) return override;
  if (isTauri()) return tauriEditBackend;
  // A plain browser has no database: edits go to an in-memory copy of the fixture.
  fallback ??= createSyntheticEditBackend();
  return fallback;
}
