import type { EditField, EpisodeEdit, EpisodeEditSaved } from "./editBackend";

/** Trust the lock key from the local snapshot, which can differ from the field key. */
export function episodeEdit(
  id: string,
  changes: EditField[],
  fromProvider: ReadonlySet<string> = new Set(),
): EpisodeEdit {
  const protect = new Set<string>();
  const unprotect = new Set<string>();
  for (const field of changes) {
    if (field.lock === null) continue;
    (fromProvider.has(field.key) ? unprotect : protect).add(field.lock);
  }
  return { id, changes, protect: [...protect], unprotect: [...unprotect] };
}

/** The transaction reports exactly which locks it changed, including lock-only resets. */
export function undoEpisodeEdit(id: string, report: EpisodeEditSaved): EpisodeEdit {
  return {
    id,
    changes: report.saved.previous,
    protect: report.removed_locks,
    unprotect: report.added_locks,
  };
}

export function episodeChanged(report: EpisodeEditSaved): boolean {
  return report.saved.changed.length + report.added_locks.length + report.removed_locks.length > 0;
}
