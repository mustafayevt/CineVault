//! File versions are keyed by physical NFO name, not by episode. A multi-episode file has
//! one version, and a second configured name cannot silently clobber an edited first name.
use std::io;
use std::path::{Path, PathBuf};

use cv_db::{Database, DbResult, repo::nfo_revision};
use cv_domain::ItemId;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::paths::NfoTargets;
use super::service::NfoError;

pub(super) fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn current(path: &Path) -> io::Result<Option<String>> {
    match cv_fs::retry("checking an NFO", path, || std::fs::read(path)) {
        Ok(bytes) => Ok(Some(digest(&bytes))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Capture the bytes at read time, before a parser or database transaction can take time.
pub(super) struct Observed {
    path: String,
    digest: Option<String>,
}

impl Observed {
    pub fn read(path: &Path, bytes: &[u8]) -> Self {
        Self {
            path: cv_fs::paths::key(path),
            digest: Some(digest(bytes)),
        }
    }

    pub fn save(self, conn: &Connection, read_items: Vec<ItemId>) -> DbResult<Change> {
        let before = nfo_revision::get(conn, &self.path)?;
        nfo_revision::set(conn, &self.path, self.digest.as_deref())?;
        Ok(Change {
            path: self.path,
            before,
            after: self.digest,
            read_items,
        })
    }
}

/// Undo returns to the old observation too. In particular, undoing an explicit replacement
/// must leave the restored external edit protected against the next automatic write.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Change {
    pub path: String,
    before: Option<String>,
    after: Option<String>,
    /// Items this file supplied on Read NFO. A shared episode file has one observation.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub read_items: Vec<ItemId>,
}

impl Change {
    pub fn undo(&self, conn: &Connection) -> DbResult<()> {
        if nfo_revision::get(conn, &self.path)? == self.after {
            nfo_revision::set(conn, &self.path, self.before.as_deref())?;
        }
        Ok(())
    }
}

struct Version {
    path: PathBuf,
    on_disk: Option<String>,
    known: Option<String>,
    write: bool,
}

impl Version {
    fn changed(&self) -> bool {
        self.known.is_some() && self.known != self.on_disk && (self.write || self.on_disk.is_some())
    }
}

/// Snapshot every candidate before the first write, including names slated for cleanup.
pub(super) struct Versions(Vec<Version>);

impl Versions {
    pub fn inspect(db: &Database, targets: &NfoTargets) -> Result<Self, NfoError> {
        let previous = db.read(|conn| {
            targets
                .candidates
                .iter()
                .map(|path| nfo_revision::get(conn, &cv_fs::paths::key(path)))
                .collect::<DbResult<Vec<_>>>()
        })?;
        let mut versions = Vec::new();
        for (path, known) in targets.candidates.iter().zip(previous) {
            let write = targets.write.contains(path);
            versions.push(Version {
                path: path.clone(),
                on_disk: current(path)?,
                known,
                write,
            });
        }
        Ok(Self(versions))
    }

    pub fn conflict(&self) -> Option<&Path> {
        self.0
            .iter()
            .find(|v| v.changed())
            .map(|v| v.path.as_path())
    }

    /// Bind confirmation to all candidate names, roles and observed bytes. Renaming a file,
    /// deleting it, changing the naming policy or editing it again invalidates the review.
    pub fn token(&self) -> String {
        let mut hash = Sha256::new();
        for version in &self.0 {
            hash.update(cv_fs::paths::key(&version.path));
            hash.update([0, u8::from(version.write)]);
            hash.update(version.on_disk.as_deref().unwrap_or("-"));
            hash.update([0]);
        }
        hash.finalize().iter().map(|b| format!("{b:02x}")).collect()
    }

    pub fn unverified(&self, path: &Path) -> bool {
        self.0
            .iter()
            .any(|v| v.path == path && (v.changed() || v.known.is_none()))
    }

    pub fn verify(&self, path: &Path) -> io::Result<()> {
        let actual = current(path)?;
        if self.0.iter().any(|v| v.path == path && v.on_disk == actual) {
            Ok(())
        } else {
            Err(io::Error::other(
                "The NFO changed during the rewrite. Review the file and try again.",
            ))
        }
    }

    /// Use the bytes handed to the writer. Reading back here could silently accept a
    /// concurrent external edit. Unchanged files keep their original comments/encoding.
    pub fn record(
        &self,
        db: &Database,
        path: &Path,
        written: Option<&str>,
        unchanged: bool,
    ) -> DbResult<Option<Change>> {
        let Some(version) = self.0.iter().find(|v| v.path == path) else {
            return Ok(None);
        };
        let after = if unchanged {
            version.on_disk.clone()
        } else {
            written.map(|text| digest(text.as_bytes()))
        };
        if after == version.known {
            return Ok(None);
        }
        let observed = Observed {
            path: cv_fs::paths::key(path),
            digest: after,
        };
        db.write(move |conn| observed.save(conn, Vec::new()))
            .map(Some)
    }
}
