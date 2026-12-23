//! Backup controls on the desktop. Only the browser requires an owner password.
use crate::boot::Boot;
use cv_ipc::backups::{BackupActionDto, BackupSummaryDto};

#[tauri::command]
#[specta::specta]
pub async fn manage_backups(
    boot: tauri::State<'_, Boot>,
    action: BackupActionDto,
    password: Option<String>,
) -> Result<BackupSummaryDto, String> {
    drop(password);
    let services = boot
        .services()
        .cloned()
        .ok_or("The library is unavailable.")?;
    cv_ipc::backups::manage_backups(services, action).await
}
