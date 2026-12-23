//! Stage all requested changes before writing so a refused field cannot leave a partial batch.
use super::{
    EditError, EditService, FieldEntry, FieldError, ItemId, ItemKind, MetaField, NfoSettings,
    SaveReport, fields, lock_key, not_found,
};
use cv_db::DbError;
use cv_db::repo::{field_locks, get_item, set_field_lock, set_user_rating, update_item};
use cv_domain::Item;
use rusqlite::Connection;
use std::collections::HashSet;

/// Values and protection changes for one episode.
pub struct EpisodeEdit {
    pub id: ItemId,
    pub changes: Vec<FieldEntry>,
    pub protect: Vec<String>,
    pub unprotect: Vec<String>,
}

/// The actual changes, in the same order as the request.
pub struct EpisodeEditReport {
    pub saved: SaveReport,
    pub added_locks: Vec<String>,
    pub removed_locks: Vec<String>,
}

struct Pending {
    item: Item,
    id: ItemId,
    locks: Vec<(MetaField, bool)>,
    report: EpisodeEditReport,
}

fn stage(conn: &Connection, edit: EpisodeEdit) -> Result<Pending, EditError> {
    let id = edit.id;
    let mut item = get_item(conn, id)?
        .filter(|item| item.kind() == ItemKind::Episode)
        .ok_or(EditError::NotFound)?;
    let mut previous = Vec::new();
    let mut seen = HashSet::new();
    for change in edit.changes {
        let key = change.key;
        if !seen.insert(key.clone()) {
            return Err(FieldError::new(&key, "This field appears twice.").into());
        }
        let before = fields::read_field(&item, &key)
            .ok_or_else(|| FieldError::new(&key, "Choose an episode field."))?;
        if before != change.value {
            fields::apply_change(&mut item, &key, &change.value)?;
            if fields::read_field(&item, &key).as_ref() != Some(&before) {
                previous.push(FieldEntry {
                    lock: lock_key(ItemKind::Episode, &key).map(str::to_owned),
                    key,
                    value: before,
                });
            }
        }
    }
    let existing = field_locks(conn, id)?;
    let mut locks = Vec::new();
    let mut added_locks = Vec::new();
    let mut removed_locks = Vec::new();
    seen.clear();
    for (keys, protect) in [(edit.protect, true), (edit.unprotect, false)] {
        for key in keys {
            let Some(field) =
                MetaField::from_key(&key).filter(|field| field.applies_to(ItemKind::Episode))
            else {
                return Err(EditError::NotLockable(key));
            };
            if !seen.insert(field.key().to_owned()) {
                return Err(FieldError::new(&key, "Choose just one protection setting.").into());
            }
            if existing.contains(field) != protect {
                locks.push((field, protect));
                if protect {
                    added_locks.push(key)
                } else {
                    removed_locks.push(key)
                }
            }
        }
    }
    let saved = SaveReport {
        changed: previous.iter().map(|entry| entry.key.clone()).collect(),
        previous,
        nfo_files_written: 0,
        nfo_problem: None,
    };
    Ok(Pending {
        id,
        item,
        locks,
        report: EpisodeEditReport {
            saved,
            added_locks,
            removed_locks,
        },
    })
}

impl EditService {
    /// Saves values and their protection together, then refreshes the affected NFO files.
    /// The first changed entry carries the batch's NFO count and any write problem.
    ///
    /// # Errors
    /// No edits are committed if any episode, value or lock is invalid or a database write fails.
    pub fn save_episodes(
        &self,
        edits: Vec<EpisodeEdit>,
        settings: &NfoSettings,
    ) -> Result<Vec<EpisodeEditReport>, EditError> {
        let mut pending = self
            .db
            .write(move |tx| {
                let mut seen = HashSet::new();
                let mut pending = Vec::new();
                for edit in edits {
                    if !seen.insert(edit.id) {
                        return Ok(Err(EditError::Invalid(FieldError::new(
                            "id",
                            "An episode appears twice.",
                        ))));
                    }
                    match stage(tx, edit) {
                        Ok(entry) => pending.push(entry),
                        Err(EditError::Db(DbError::ItemNotFound(_))) => {
                            return Ok(Err(EditError::NotFound));
                        }
                        Err(err) => return Ok(Err(err)),
                    }
                }
                for entry in &pending {
                    let changed = &entry.report.saved.changed;
                    if !changed.is_empty() {
                        update_item(tx, &entry.item)?;
                        if changed.iter().any(|key| key == "user_rating") {
                            set_user_rating(tx, entry.id, entry.item.core.ratings.user_rating())?;
                        }
                    }
                    for &(field, protect) in &entry.locks {
                        set_field_lock(tx, entry.id, field, protect)?;
                    }
                }
                Ok(Ok(pending))
            })
            .map_err(not_found)??;
        let ids = pending
            .iter()
            .filter(|entry| !entry.report.saved.changed.is_empty())
            .map(|entry| entry.id)
            .collect();
        if let Some(entry) = pending
            .iter_mut()
            .find(|entry| !entry.report.saved.changed.is_empty())
        {
            let saved = &mut entry.report.saved;
            (saved.nfo_files_written, saved.nfo_problem) = self.rewrite_nfo_of(ids, settings);
        }
        Ok(pending.into_iter().map(|entry| entry.report).collect())
    }
}
