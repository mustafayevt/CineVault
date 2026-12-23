//! Shared desktop and owner-only browser controls. No passphrase enters the backup service.
use cv_app::backups::recovery::{Scope, Selection};
use cv_app::services::AppServices;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum RestoreScopeDto {
    Library,
    Settings,
    Profiles,
}

#[derive(Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BackupActionDto {
    List,
    Create,
    Configure {
        interval_days: u32,
        keep: u32,
        folder: Option<String>,
    },
    Verify {
        name: String,
    },
    Schedule {
        name: String,
        digest: String,
        scope: RestoreScopeDto,
    },
    Cancel,
}

impl BackupActionDto {
    /// A browser can only work in the directory set on the host.
    pub fn allowed_in_browser(&self) -> bool {
        !matches!(
            self,
            Self::Configure {
                folder: Some(_),
                ..
            }
        )
    }
}

#[derive(Serialize, Type)]
pub struct BackupReportDto {
    pub digest: String,
    pub schema: u32,
    pub settings: Option<u32>,
    pub items: u32,
    pub files: u32,
    pub missing: u32,
    pub inaccessible: u32,
    pub changed: u32,
    pub examples: Vec<String>,
    pub canceled_jobs: u32,
}

#[derive(Serialize, Type)]
pub struct BackupSummaryDto {
    pub unavailable: bool,
    pub directory: String,
    pub interval_days: u32,
    pub keep: u32,
    pub copies: Vec<String>,
    pub created: Option<String>,
    pub pending: Option<String>,
    pub report: Option<BackupReportDto>,
}

pub async fn manage_backups(
    services: Arc<AppServices>,
    action: BackupActionDto,
) -> Result<BackupSummaryDto, String> {
    cv_jobs::client::spawn_blocking(move || {
        services.backups().manage(|backups| {
            let mut created = None;
            let mut report = None;
            match action {
                BackupActionDto::List => {}
                BackupActionDto::Create => created = Some(backups.create()?),
                BackupActionDto::Cancel => backups.cancel()?,
                BackupActionDto::Configure {
                    interval_days,
                    keep,
                    folder,
                } => {
                    backups.configure(interval_days, keep, folder.map(PathBuf::from).as_deref())?
                }
                BackupActionDto::Schedule {
                    name,
                    digest,
                    scope,
                } => {
                    let scope = match scope {
                        RestoreScopeDto::Library => Scope::Library,
                        RestoreScopeDto::Settings => Scope::Settings,
                        RestoreScopeDto::Profiles => Scope::Profiles,
                    };
                    backups.schedule(&Selection {
                        name,
                        digest,
                        scope,
                    })?;
                }
                BackupActionDto::Verify { name } => {
                    let verified = backups.verify(&name)?;
                    let count = |n: u64| u32::try_from(n).unwrap_or(u32::MAX);
                    report = Some(BackupReportDto {
                        digest: verified.digest,
                        schema: verified.schema,
                        settings: verified.settings,
                        items: count(verified.items),
                        files: count(verified.files),
                        missing: count(verified.missing),
                        changed: count(verified.changed),
                        inaccessible: count(verified.inaccessible),
                        canceled_jobs: count(verified.canceled_jobs),
                        examples: verified.examples,
                    });
                }
            }
            let status = backups.status()?;
            Ok(BackupSummaryDto {
                unavailable: status.unavailable,
                directory: status.directory.to_string_lossy().into_owned(),
                interval_days: status.policy.interval_days,
                keep: status.policy.keep,
                copies: status.copies,
                pending: status.pending.map(|s| s.name),
                created,
                report,
            })
        })
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browsers_cannot_select_a_writable_host_path_or_reset_it() {
        let configure = |folder| BackupActionDto::Configure {
            interval_days: 1,
            keep: 7,
            folder,
        };
        assert!(!configure(Some("/private".into())).allowed_in_browser());
        assert!(!configure(Some(String::new())).allowed_in_browser());
        assert!(configure(None).allowed_in_browser());
    }
}
