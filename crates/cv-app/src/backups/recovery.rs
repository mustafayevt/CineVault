//! Manual snapshots and recovery. The only operation that replaces live data takes an
//! owner guard and runs before the first library connection or worker is started.
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use cv_db::backup;
use rusqlite::{Connection, MAIN_DB, OpenFlags, backup::NO_PROGRESS};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::app_settings::AppSettings;
use crate::owner::OwnerGuard;
use crate::settings::{SETTINGS_VERSION, SettingsStore};

mod drill;
mod encrypted;

/// Restrict access before any SQLite data or preferences enter a shared folder.
fn private_dir(parent: &Path, prefix: &str) -> io::Result<tempfile::TempDir> {
    let mut builder = tempfile::Builder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(fs::Permissions::from_mode(0o700));
    }
    builder.prefix(prefix).tempdir_in(parent)
}

fn private_file(path: &Path) -> io::Result<File> {
    let mut options = fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.write(true).create_new(true).open(path)
}

const POLICY: &str = "backup-policy.json";
const PENDING: &str = "pending-restore.json";
const MAX_COPY: u64 = 16 * 1024 * 1024 * 1024;
const MAX_SETTINGS: u64 = 4 * 1024 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Invalid(&'static str),
    #[error(transparent)]
    Io(#[from] io::Error),
    #[error(transparent)]
    Sql(#[from] rusqlite::Error),
    #[error(transparent)]
    Db(#[from] cv_db::DbError),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Settings(#[from] crate::settings::SettingsError),
}

pub type Result<T> = std::result::Result<T, Error>;
use Error::Invalid;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Policy {
    pub interval_days: u32,
    pub keep: u32,
    pub destination: Option<PathBuf>,
}

impl Default for Policy {
    fn default() -> Self {
        Self {
            interval_days: 1,
            keep: backup::KEEP as u32,
            destination: None,
        }
    }
}

impl Policy {
    fn validate(&self) -> Result<()> {
        if !(1..=30).contains(&self.interval_days) || !(1..=90).contains(&self.keep) {
            return Err(Invalid(
                "Choose 1 to 30 days and keep 1 to 90 scheduled copies.",
            ));
        }
        if let Some(dir) = &self.destination
            && (!dir.is_absolute()
                || !dir
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|name| name.starts_with("CineVault-backups-")))
        {
            return Err(Invalid("Invalid backup destination."));
        }
        Ok(())
    }
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Library,
    Settings,
    Profiles,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Selection {
    pub name: String,
    pub digest: String,
    pub scope: Scope,
}

#[derive(Debug, Serialize)]
pub struct Status {
    pub unavailable: bool,
    pub copies: Vec<String>,
    pub directory: PathBuf,
    pub policy: Policy,
    pub pending: Option<Selection>,
}

#[derive(Debug, Default, Serialize)]
pub struct Report {
    pub digest: String,
    pub schema: u32,
    pub items: u64,
    pub settings: Option<u32>,
    pub files: u64,
    pub missing: u64,
    pub changed: u64,
    pub inaccessible: u64,
    pub examples: Vec<String>,
    pub canceled_jobs: u64,
}

/// All paths passed from clients are opaque names under a single managed directory.
pub struct Recovery<'a> {
    root: &'a Path,
}

impl<'a> Recovery<'a> {
    pub fn new(root: &'a Path) -> Self {
        Self { root }
    }

    pub fn policy(&self) -> Result<Policy> {
        let policy: Policy = read_json(&self.root.join(POLICY))?.unwrap_or_default();
        policy.validate()?;
        Ok(policy)
    }

    pub(crate) fn directory(&self, policy: &Policy) -> Result<PathBuf> {
        let path = policy
            .destination
            .clone()
            .unwrap_or_else(|| self.root.join(backup::BACKUPS_DIR));
        if !path.try_exists()? && policy.destination.is_none() {
            return Ok(path);
        }
        if !path.symlink_metadata()?.is_dir() {
            return Err(Invalid("The backup destination is unavailable."));
        }
        Ok(path)
    }

    /// A changed path must be a folder chosen locally. Reserve our own child there so the
    /// scheduled retention policy can never prune another library's copies.
    pub fn configure(&self, interval_days: u32, keep: u32, folder: Option<&Path>) -> Result<()> {
        if self.pending()?.is_some() {
            return Err(Invalid(
                "Cancel the scheduled restore before changing backup settings.",
            ));
        }
        let mut policy = Policy {
            interval_days,
            keep,
            destination: self.policy()?.destination,
        };
        policy.validate()?;
        if let Some(dir) = folder {
            policy.destination = if dir.as_os_str().is_empty() {
                None
            } else if dir.is_absolute() && dir.symlink_metadata()?.is_dir() {
                Some(private_dir(dir, "CineVault-backups-")?.keep())
            } else {
                return Err(Invalid("Select an existing absolute folder."));
            };
        }
        cv_fs::write_atomic_with_mode(
            &self.root.join(POLICY),
            &serde_json::to_vec(&policy)?,
            0o600,
        )?;
        Ok(())
    }

    fn list_copies(&self, policy: &Policy) -> Result<Vec<String>> {
        let directory = self.directory(policy)?;
        let mut copies = Vec::new();
        if directory.try_exists()? {
            for entry in fs::read_dir(&directory)? {
                let entry = entry?;
                if entry.file_type()?.is_file()
                    && let Some(name) = entry.file_name().to_str()
                    && valid_name(name)
                {
                    copies.push(name.to_owned());
                }
            }
        }
        copies.sort_unstable_by(|a, b| b.cmp(a));
        Ok(copies)
    }

    pub fn status(&self) -> Result<Status> {
        let policy = self.policy()?;
        // Keep Cancel and the destination picker usable when a drive is offline.
        // Writes, verification and restore still require a checked destination.
        let directory = policy
            .destination
            .clone()
            .unwrap_or_else(|| self.root.join(backup::BACKUPS_DIR));
        let copies = self.list_copies(&policy);
        Ok(Status {
            unavailable: copies.is_err(),
            copies: copies.unwrap_or_default(),
            directory,
            policy,
            pending: self.pending()?,
        })
    }

    fn selected(&self, name: &str) -> Result<PathBuf> {
        if !valid_name(name) {
            return Err(Invalid("Select a library backup."));
        }
        let path = self.directory(&self.policy()?)?.join(name);
        check_file(&path, MAX_COPY)?;
        Ok(path)
    }

    pub fn create(&self) -> Result<String> {
        self.snapshot("manual")
    }

    fn snapshot(&self, kind: &str) -> Result<String> {
        let live = self.root.join("library.db");
        check_file(&live, MAX_COPY)?;
        let directory = self.directory(&self.policy()?)?;
        fs::create_dir_all(&directory)?;
        let temp = private_dir(&directory, ".snapshot-")?;
        let path = temp.path().join("snapshot.db");
        drop(private_file(&path)?);
        let source = Connection::open_with_flags(&live, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        source.backup(MAIN_DB, &path, NO_PROGRESS)?;
        let mut settings = self.settings()?;
        settings.values.retain(|key, _| portable(key));
        {
            let db = Connection::open(&path)?;
            db.pragma_update(None, "journal_mode", "DELETE")?;
            db.execute_batch("CREATE TABLE cv_portable_preferences (data TEXT NOT NULL)")?;
            db.execute(
                "INSERT INTO cv_portable_preferences VALUES (?1)",
                [serde_json::to_string(&settings)?],
            )?;
        }
        self.publish(&path, kind)
    }

    fn publish(&self, path: &Path, kind: &str) -> Result<String> {
        check_file(path, MAX_COPY)?;
        self.drill(path, false)?;
        let name = format!(
            "{kind}-{}.db",
            chrono::Utc::now().format("%Y%m%d-%H%M%S-%9f")
        );
        let directory = self.directory(&self.policy()?)?;
        cv_fs::sync_file(path)?;
        cv_fs::persist_new(path, &directory.join(&name))?;
        Ok(name)
    }

    pub fn verify(&self, name: &str) -> Result<Report> {
        Ok(self.drill(&self.selected(name)?, true)?.report)
    }

    pub fn pending(&self) -> Result<Option<Selection>> {
        read_json(&self.root.join(PENDING))
    }

    pub fn cancel(&self) -> Result<()> {
        cv_fs::remove_own_file(&self.root.join(PENDING))?;
        // A completed restore must not be replayed after a power loss.
        #[cfg(unix)]
        File::open(self.root)?.sync_all()?;
        Ok(())
    }

    pub fn schedule(&self, selection: &Selection) -> Result<()> {
        self.reviewed(selection)?;
        let target = self.root.join(PENDING);
        let temp = cv_fs::write_temp_with_mode(&target, &serde_json::to_vec(selection)?, 0o600)?;
        if let Err(error) = cv_fs::persist_new(&temp, &target) {
            let _ = cv_fs::remove_own_file(&temp);
            return Err(error.into());
        }
        Ok(())
    }

    /// Run after the data folder lock, before starting services. Report to the owner after boot.
    pub fn startup_notice(&self, owner: &OwnerGuard) -> Option<crate::notices::AppNotice> {
        use crate::notices::{AppNotice, NoticeLevel};
        match self.start(owner) {
            Ok(None) => None,
            Ok(Some(name)) => Some(
                AppNotice::new(NoticeLevel::Info, "Backup restored")
                    .detail(format!("Safety copy saved as {name}"))
                    .source("Backups"),
            ),
            Err(error) => Some(
                AppNotice::new(NoticeLevel::Warning, "Restore could not be completed")
                    .detail(error.to_string())
                    .source("Backups"),
            ),
        }
    }

    /// Called once on desktop/server startup. Consume the instruction before applying it so
    /// even a power loss after commit cannot rewind a later session a second time.
    pub fn start(&self, owner: &OwnerGuard) -> Result<Option<String>> {
        let Some(selection) = self.pending()? else {
            return Ok(None);
        };
        self.cancel()?;
        self.restore(owner, &selection).map(Some)
    }

    /// Only call before opening the library. The safety copy is intentionally outside daily
    /// retention. SQLite rolls back the destination on any failed backup step.
    pub fn restore(&self, owner: &OwnerGuard, selection: &Selection) -> Result<String> {
        if !owner.holds(self.root) || self.pending()?.is_some() {
            return Err(Invalid(
                "Close CineVault and cancel any pending restore first.",
            ));
        }
        let drill = self.reviewed(selection)?;
        let path = self.root.join("library.db");
        if !path.try_exists()? {
            drop(cv_db::Database::open(&path)?);
        }
        let rescue = self.snapshot("rescue")?;
        match selection.scope {
            Scope::Library => {
                let mut dest =
                    Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
                dest.restore(MAIN_DB, &drill.path, NO_PROGRESS)?;
            }
            scope => {
                let mut current = self.settings()?;
                let applies =
                    |key: &str| portable(key) && (scope == Scope::Settings || profile(key));
                current.values.retain(|key, _| !applies(key));
                let saved = drill
                    .preferences
                    .ok_or(Invalid("No portable preferences in this copy."))?;
                current
                    .values
                    .extend(saved.values.into_iter().filter(|(key, _)| applies(key)));
                SettingsStore::new(self.root.join("settings.json")).save(&current)?;
            }
        }
        Ok(rescue)
    }

    fn settings(&self) -> Result<AppSettings> {
        #[derive(Deserialize)]
        struct Envelope {
            version: u32,
            settings: AppSettings,
        }
        let Some(envelope): Option<Envelope> = read_json(&self.root.join("settings.json"))? else {
            return Ok(AppSettings::default());
        };
        if envelope.version != SETTINGS_VERSION {
            return Err(Invalid(
                "Update CineVault settings before making a portable backup.",
            ));
        }
        Ok(envelope.settings)
    }
}

fn profile(key: &str) -> bool {
    key.starts_with("artwork.names.")
        || matches!(
            key,
            "renamer.active-profile"
                | "renamer.profiles"
                | "renamer.cleanup-unwanted"
                | "renamer.unwanted-patterns"
                | "renamer.keep-subfolders"
                | "renamer.metadata-only"
                | "renamer.after-scrape"
                | "naming.colon"
        )
}

fn portable(key: &str) -> bool {
    profile(key)
        || matches!(
            key,
            "appearance.motion"
                | "appearance.palette"
                | "appearance.theme"
                | "appearance.zoom"
                | "general.language"
                | "general.locale"
                | "metadata.artwork-names"
                | "metadata.collection-name-replacement"
                | "metadata.country"
                | "metadata.fallback-language"
                | "metadata.language"
                | "metadata.local-release-date"
                | "metadata.nfo-all-actors"
                | "metadata.nfo-artwork-urls"
                | "metadata.nfo-certification"
                | "metadata.nfo-clean"
                | "metadata.nfo-collection-tmdb-id"
                | "metadata.nfo-create-outline"
                | "metadata.nfo-date-added"
                | "metadata.nfo-date-added-source"
                | "metadata.nfo-disc-folder"
                | "metadata.nfo-end-date"
                | "metadata.nfo-episodeguide"
                | "metadata.nfo-external-audio"
                | "metadata.nfo-fileinfo"
                | "metadata.nfo-format"
                | "metadata.nfo-language"
                | "metadata.nfo-lockdata"
                | "metadata.nfo-mediaportal-style"
                | "metadata.nfo-movie-names"
                | "metadata.nfo-outline-first-sentence"
                | "metadata.nfo-season-names"
                | "metadata.nfo-set-names"
                | "metadata.nfo-single-studio"
                | "metadata.nfo-trailer"
                | "metadata.original-title-languages"
                | "metadata.scrape-do-not-overwrite"
                | "metadata.scrape-fields-episode"
                | "metadata.scrape-fields-movie"
                | "metadata.scrape-fields-show"
        )
        || matches!(
            key,
            "subtitles.language-style"
                | "subtitles.language"
                | "subtitles.forced"
                | "subtitles.sdh"
                | "tv.episode-order"
                | "movies.collections.auto-group"
                | "providers.language"
                | "providers.prefer-original-title"
        )
}

fn valid_name(name: &str) -> bool {
    backup::is_daily_name(name)
        || ["manual-", "rescue-", "import-"].iter().any(|prefix| {
            name.strip_prefix(prefix)
                .and_then(|s| s.strip_suffix(".db"))
                .is_some_and(|id| {
                    id.len() == 25
                        && id.bytes().enumerate().all(|(i, c)| {
                            if matches!(i, 8 | 15) {
                                c == b'-'
                            } else {
                                c.is_ascii_digit()
                            }
                        })
                })
        })
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    if !path.try_exists()? {
        return Ok(None);
    }
    check_file(path, MAX_SETTINGS)?;
    Ok(Some(serde_json::from_reader(
        File::open(path)?.take(MAX_SETTINGS + 1),
    )?))
}

fn check_file(path: &Path, limit: u64) -> Result<()> {
    let meta = path.symlink_metadata()?;
    if !meta.is_file() || meta.len() > limit || meta.len() == 0 {
        return Err(Invalid(
            "The selected file is empty, too large or not a regular file.",
        ));
    }
    Ok(())
}
