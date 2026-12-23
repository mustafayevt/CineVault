//! The Tauri surface of the edit commands.
//!
//! The state, the DTOs and the command bodies live in [`cv_ipc::edit`].

use tauri::State;

use crate::nfo_ipc::NfoState;
use crate::settings_ipc::SettingsState;
use crate::sources_ipc::LibraryState;

pub use cv_ipc::edit::*;

#[tauri::command]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
pub async fn save_episode_edit(
    library: State<'_, LibraryState>,
    nfo: State<'_, NfoState>,
    edit: State<'_, EditState>,
    settings: State<'_, SettingsState>,
    id: String,
    changes: Vec<EditFieldDto>,
    protect: Vec<String>,
    unprotect: Vec<String>,
) -> Result<EpisodeEditSavedDto, EditCommandError> {
    cv_ipc::edit::save_episode_edit(
        &library,
        &nfo,
        &edit,
        &settings,
        EpisodeEditDto {
            id,
            changes,
            protect,
            unprotect,
        },
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn save_episode_edits(
    library: State<'_, LibraryState>,
    nfo: State<'_, NfoState>,
    edit: State<'_, EditState>,
    settings: State<'_, SettingsState>,
    edits: Vec<EpisodeEditDto>,
) -> Result<Vec<EpisodeEditSavedDto>, EditCommandError> {
    cv_ipc::edit::save_episode_edits(&library, &nfo, &edit, &settings, edits).await
}

/// Every editable field of an item with its lock key, the locked fields and the item lock.
#[tauri::command]
#[specta::specta]
pub async fn get_item_edit(
    library: State<'_, LibraryState>,
    nfo: State<'_, NfoState>,
    edit: State<'_, EditState>,
    id: String,
) -> Result<ItemEditDto, EditCommandError> {
    cv_ipc::edit::get_item_edit(&library, &nfo, &edit, id).await
}

/// Saves the given fields of an item and rewrites its NFO files. Nothing is saved when any value
/// is refused. The reply holds the previous values for Undo.
#[tauri::command]
#[specta::specta]
pub async fn save_item_edit(
    library: State<'_, LibraryState>,
    nfo: State<'_, NfoState>,
    edit: State<'_, EditState>,
    settings: State<'_, SettingsState>,
    id: String,
    changes: Vec<EditFieldDto>,
) -> Result<EditSavedDto, EditCommandError> {
    cv_ipc::edit::save_item_edit(&library, &nfo, &edit, &settings, id, changes).await
}

/// Uses the original title (`original`) or the localized title as the title of the given movies
/// and shows, and rewrites their NFO files. Titles without another original title are left alone.
#[tauri::command]
#[specta::specta]
pub async fn set_title_choice(
    library: State<'_, LibraryState>,
    nfo: State<'_, NfoState>,
    edit: State<'_, EditState>,
    settings: State<'_, SettingsState>,
    ids: Vec<String>,
    original: bool,
) -> Result<TitleChoiceDto, EditCommandError> {
    cv_ipc::edit::set_title_choice(&library, &nfo, &edit, &settings, ids, original).await
}

/// Uses the original title for every movie and show whose original language is one of
/// `metadata.original-title-languages`.
#[tauri::command]
#[specta::specta]
pub async fn use_original_title_for_languages(
    library: State<'_, LibraryState>,
    nfo: State<'_, NfoState>,
    edit: State<'_, EditState>,
    settings: State<'_, SettingsState>,
) -> Result<TitleChoiceDto, EditCommandError> {
    cv_ipc::edit::use_original_title_for_languages(&library, &nfo, &edit, &settings).await
}

/// Locks or unlocks one field against scraping and NFO re-reading. `field` is a lock key.
#[tauri::command]
#[specta::specta]
pub async fn set_field_lock(
    library: State<'_, LibraryState>,
    nfo: State<'_, NfoState>,
    edit: State<'_, EditState>,
    id: String,
    field: String,
    locked: bool,
) -> Result<(), EditCommandError> {
    cv_ipc::edit::set_field_lock(&library, &nfo, &edit, id, field, locked).await
}

/// Locks or unlocks the whole item.
#[tauri::command]
#[specta::specta]
pub async fn set_item_lock(
    library: State<'_, LibraryState>,
    nfo: State<'_, NfoState>,
    edit: State<'_, EditState>,
    id: String,
    locked: bool,
) -> Result<(), EditCommandError> {
    cv_ipc::edit::set_item_lock(&library, &nfo, &edit, id, locked).await
}
