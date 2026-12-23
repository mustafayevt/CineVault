//! The backup checks with a clock the tests move: due, not due, failing, reported and stopped.

use std::sync::Arc;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use cv_db::Database;

use crate::notices::{AppNotice, NoticeHub};
use tempfile::TempDir;

use super::*;

const HOUR: Duration = Duration::from_secs(60 * 60);

/// A library, its backups and a clock that starts now and moves when the test says.
struct Fixture {
    _dir: TempDir,
    backups: Arc<LibraryBackups>,
    ahead: Arc<Mutex<Duration>>,
    notices: Arc<Mutex<Vec<AppNotice>>>,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let db = Arc::new(Database::open(dir.path().join("library.db")).unwrap());
        let ahead = Arc::new(Mutex::new(Duration::ZERO));
        let clock = {
            let ahead = Arc::clone(&ahead);
            Arc::new(move || SystemTime::now() + *ahead.lock().unwrap())
        };
        let hub = Arc::new(NoticeHub::new());
        let notices = Arc::new(Mutex::new(Vec::new()));
        {
            let notices = Arc::clone(&notices);
            hub.subscribe(move |notice| {
                notices.lock().unwrap().push(notice.clone());
                true
            });
        }
        let backups = Arc::new(LibraryBackups::new(db, hub).with_clock(clock));
        Self {
            _dir: dir,
            backups,
            ahead,
            notices,
        }
    }

    fn later(&self, by: Duration) {
        *self.ahead.lock().unwrap() += by;
    }

    /// Makes the backup of the clock's day fail: a folder stands where its partial copy goes.
    fn block(&self) {
        let ahead = *self.ahead.lock().unwrap();
        let name = format!("{}.partial", today_after(ahead));
        std::fs::create_dir_all(self.backups.dir().join(name)).unwrap();
    }

    fn notices(&self) -> Vec<AppNotice> {
        self.notices.lock().unwrap().clone()
    }

    fn files(&self) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(self.backups.dir())
            .map(|rd| {
                rd.map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                    .collect()
            })
            .unwrap_or_default();
        names.sort();
        names
    }
}

fn today_after(by: Duration) -> String {
    backup::file_name(DateTime::<Local>::from(SystemTime::now() + by).date_naive())
}

#[test]
fn a_library_without_a_backup_gets_one() {
    let f = Fixture::new();
    let BackupCheck::Written(path) = f.backups.check() else {
        panic!("no backup written");
    };
    assert_eq!(path.parent(), Some(f.backups.dir()));
    assert_eq!(f.files(), [today_after(Duration::ZERO)]);
}

#[test]
fn a_recent_backup_is_left_alone() {
    let f = Fixture::new();
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    f.later(5 * HOUR);
    assert_eq!(f.backups.check(), BackupCheck::NotDue);
    assert_eq!(f.files().len(), 1);
}

#[test]
fn a_day_old_backup_is_followed_by_todays() {
    let f = Fixture::new();
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    f.later(25 * HOUR);
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    let mut expected = vec![today_after(Duration::ZERO), today_after(25 * HOUR)];
    expected.sort();
    assert_eq!(f.files(), expected);
}

#[test]
fn a_failed_backup_is_tried_again_at_the_next_check() {
    let f = Fixture::new();
    // A file where the folder should be: the backup cannot be written.
    std::fs::write(f.backups.dir(), b"in the way").unwrap();
    assert!(matches!(f.backups.check(), BackupCheck::Failed(_)));
    assert!(matches!(f.backups.check(), BackupCheck::Failed(_)));
    std::fs::remove_file(f.backups.dir()).unwrap();
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
}

#[test]
fn a_partial_copy_is_removed_by_a_check_that_is_not_due() {
    let f = Fixture::new();
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    let partial = f
        .backups
        .dir()
        .join(format!("{}.partial", today_after(Duration::ZERO)));
    std::fs::write(&partial, b"half").unwrap();
    assert_eq!(f.backups.check(), BackupCheck::NotDue);
    assert!(!partial.exists());
}

#[tokio::test]
async fn the_schedule_checks_after_its_delay_and_stops_when_aborted() {
    let f = Fixture::new();
    let schedule = BackupSchedule {
        first_check: Duration::from_millis(20),
        every: Duration::from_millis(20),
    };
    let task = tokio::spawn(Arc::clone(&f.backups).run(schedule));
    let deadline = std::time::Instant::now() + Duration::from_secs(20);
    let written = |f: &Fixture| {
        f.files()
            .iter()
            .filter(|name| backup::is_daily_name(name))
            .count()
    };
    while written(&f) == 0 {
        assert!(std::time::Instant::now() < deadline, "no backup written");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    task.abort();
    assert!(task.await.unwrap_err().is_cancelled());
    // Nothing checks any more: a backup that is now due is not written.
    f.later(25 * HOUR);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(written(&f), 1);
}

#[test]
fn backups_failing_for_three_days_are_reported_once_and_cleared_by_a_success() {
    let f = Fixture::new();
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    let good_day = DateTime::<Local>::from(SystemTime::now())
        .format("%-d %B %Y")
        .to_string();

    // Due a day later; failing for two days says nothing.
    for _ in 0..3 {
        f.later(25 * HOUR);
        f.block();
        assert!(matches!(f.backups.check(), BackupCheck::Failed(_)));
    }
    assert!(f.notices().is_empty());

    // The third day of failures is reported, once.
    f.later(24 * HOUR);
    f.block();
    assert!(matches!(f.backups.check(), BackupCheck::Failed(_)));
    f.later(HOUR);
    f.block();
    assert!(matches!(f.backups.check(), BackupCheck::Failed(_)));
    let notices = f.notices();
    assert_eq!(notices.len(), 1, "{notices:?}");
    let notice = &notices[0];
    assert_eq!(
        notice.title,
        format!("The library has not been backed up since {good_day}.")
    );
    assert!(notice.detail.as_deref().is_some_and(|d| !d.is_empty()));
    assert_eq!(notice.topic.as_deref(), Some(NOTICE_TOPIC));
    assert!(!notice.resolves);

    // The next good backup takes it away.
    f.later(24 * HOUR);
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    let notices = f.notices();
    assert_eq!(notices.len(), 2);
    assert!(notices[1].resolves);
    assert_eq!(notices[1].topic.as_deref(), Some(NOTICE_TOPIC));
}

#[test]
fn a_success_without_a_report_publishes_nothing() {
    let f = Fixture::new();
    f.block();
    assert!(matches!(f.backups.check(), BackupCheck::Failed(_)));
    f.later(25 * HOUR);
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    assert!(f.notices().is_empty());
}

#[test]
fn policy_limits_only_scheduled_copies_in_a_private_child() {
    let f = Fixture::new();
    let recovery = f.backups.recovery();
    assert!(recovery.configure(0, 1, None).is_err());
    assert!(recovery.configure(1, 91, None).is_err());
    recovery.configure(2, 1, Some(f._dir.path())).unwrap();
    let manual = recovery.create().unwrap();
    let dir = recovery.status().unwrap().directory;
    assert_ne!(dir, f._dir.path());
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    f.later(25 * HOUR);
    assert_eq!(f.backups.check(), BackupCheck::NotDue);
    f.later(25 * HOUR);
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    assert_eq!(recovery.status().unwrap().copies.len(), 2);
    assert!(dir.join(manual).exists());
}

#[test]
fn daily_drill_checks_a_populated_database_and_an_offline_restore_has_a_rescue_copy() {
    use recovery::{Recovery, Scope, Selection};
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let owner = crate::owner::acquire(root, "cli").unwrap().unwrap();
    let recovery = Recovery::new(root);
    let path = root.join("library.db");
    let db = Database::open(&path).unwrap();
    let directory = root.to_string_lossy().to_string();
    std::fs::write(root.join("moved.mkv"), b"small").unwrap();
    db.write(move|tx|{
        tx.execute("INSERT INTO item (kind,title) VALUES ('movie','Before')",[])?;
        tx.execute("INSERT INTO media_file (item_id,directory,filename,size_bytes) VALUES (1,?1,'missing.mkv',100),(1,?1,'moved.mkv',100)",[directory])?;
        tx.execute("INSERT INTO job (kind) VALUES ('rename')",[])?;
        Ok(())
    }).unwrap();
    let name = today_after(Duration::ZERO);
    backup::write(&db, &root.join("backups"), Local::now().date_naive()).unwrap();
    db.write(|tx| {
        tx.execute("UPDATE item SET title='After'", [])?;
        Ok(())
    })
    .unwrap();
    let report = recovery.verify(&name).unwrap();
    assert_eq!(
        (
            report.items,
            report.files,
            report.missing,
            report.changed,
            report.canceled_jobs
        ),
        (1, 2, 1, 1, 1)
    );
    let selection = Selection {
        name,
        digest: report.digest,
        scope: Scope::Library,
    };
    recovery.schedule(&selection).unwrap();
    assert!(recovery.schedule(&selection).is_err());
    assert_eq!(
        db.read(|tx| Ok(tx.query_row("SELECT title FROM item", [], |r| r.get::<_, String>(0))?))
            .unwrap(),
        "After"
    );
    drop(db);
    let rescue = recovery.start(&owner).unwrap().unwrap();
    assert!(recovery.start(&owner).unwrap().is_none());
    let current = || {
        let db = rusqlite::Connection::open(&path).unwrap();
        db.query_row("SELECT title,state FROM item,job", [], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .unwrap()
    };
    assert_eq!(current(), ("Before".into(), "canceled".into()));
    let digest = recovery.verify(&rescue).unwrap().digest;
    recovery
        .restore(
            &owner,
            &Selection {
                name: rescue,
                digest,
                scope: Scope::Library,
            },
        )
        .unwrap();
    assert_eq!(current().0, "After");
    assert_eq!(std::fs::read(root.join("moved.mkv")).unwrap(), b"small");
}

#[test]
fn restoring_a_snapshot_cannot_resume_old_moves_or_renames() {
    use crate::library_ops::RecoveryService;
    use crate::organize::recover_interrupted_batches;
    use recovery::{Recovery, Scope, Selection};

    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let owner = crate::owner::acquire(root, "cli").unwrap().unwrap();
    let recovery = Recovery::new(root);
    let path = root.join("library.db");
    let db = Arc::new(Database::open(&path).unwrap());
    db.write(|tx| {
        tx.execute_batch(
            "INSERT INTO item (id, kind, title) VALUES (1, 'movie', 'Alien');
             INSERT INTO rename_journal (batch_id, seq, item_id, op, state, error) VALUES
                ('move-stopped', 1, 1, 'move', 'failed', 'stopped: drive offline'),
                ('move-pending', 1, 1, 'move', 'planned', ''),
                ('old-rename', 1, 1, 'move', 'failed', 'interrupted before the step started'),
                ('running', 1, 1, 'move', 'done', ''),
                ('unfinished', 1, 1, 'move', 'done', ''),
                ('completed', 1, 1, 'move', 'done', '');
             INSERT INTO rename_item_mark (batch_id, item_key, state) VALUES
                ('running', '1', 'running'),
                ('unfinished', '1', 'unfinished'),
                ('completed', '1', 'done');",
        )?;
        Ok(())
    })
    .unwrap();
    let name = recovery.create().unwrap();
    let digest = recovery.verify(&name).unwrap().digest;
    // Taking and verifying a snapshot must leave live recovery available.
    assert_eq!(RecoveryService::new(db).find().unwrap().len(), 4);
    recovery
        .restore(
            &owner,
            &Selection {
                name,
                digest,
                scope: Scope::Library,
            },
        )
        .unwrap();

    let db = Arc::new(Database::open(path).unwrap());
    recover_interrupted_batches(&db).unwrap();
    let pending = RecoveryService::new(Arc::clone(&db)).find().unwrap();
    assert!(pending.is_empty(), "{pending:?}");
    db.read(|conn| {
        use cv_db::repo::rename_journal::{batch_rows, item_marks};
        assert_eq!(batch_rows(conn, "completed")?[0].state, "done");
        assert_eq!(item_marks(conn, "completed")?[0].state, "done");
        Ok(())
    })
    .unwrap();
}

#[test]
fn changed_or_untrusted_copies_never_replace_live_data() {
    let f = Fixture::new();
    let root = f._dir.path();
    let recovery = f.backups.recovery();
    let owner = crate::owner::acquire(root, "cli").unwrap().unwrap();
    let name = recovery.create().unwrap();
    assert!(recovery.verify(&format!("../{name}")).is_err());
    let path = f.backups.dir().join(&name);
    let digest = recovery.verify(&name).unwrap().digest;
    let selection = recovery::Selection {
        name: name.clone(),
        digest,
        scope: recovery::Scope::Library,
    };
    recovery.schedule(&selection).unwrap();
    {
        let db = rusqlite::Connection::open(&path).unwrap();
        db.execute(
            "INSERT INTO item (kind,title) VALUES ('movie','changed')",
            [],
        )
        .unwrap();
    }
    assert!(recovery.start(&owner).is_err());
    assert!(recovery.pending().unwrap().is_none());
    assert_eq!(
        f.backups
            .db
            .read(|db| Ok(
                db.query_row("SELECT count(*) FROM item", [], |row| row.get::<_, i64>(0))?
            ))
            .unwrap(),
        0
    );
    {
        let db = rusqlite::Connection::open(&path).unwrap();
        db.pragma_update(None, "user_version", cv_db::SCHEMA_VERSION + 1)
            .unwrap();
    }
    assert!(recovery.verify(&name).is_err());
    std::fs::write(&path, b"damaged").unwrap();
    assert!(recovery.verify(&name).is_err());
    #[cfg(unix)]
    {
        std::fs::remove_file(&path).unwrap();
        std::os::unix::fs::symlink(root.join("library.db"), &path).unwrap();
        assert!(recovery.verify(&name).is_err());
        assert!(!recovery.status().unwrap().copies.contains(&name));
    }
}

#[test]
fn restore_only_profiles_keeps_the_library_and_host_settings() {
    use crate::app_settings::AppSettings;
    use crate::settings::SettingsStore;
    use serde_json::json;
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let owner = crate::owner::acquire(root, "cli").unwrap().unwrap();
    let db = Database::open(root.join("library.db")).unwrap();
    let recovery = recovery::Recovery::new(root);
    let settings = SettingsStore::new(root.join("settings.json"));
    let save = |text: &str| {
        settings
            .save(&AppSettings {
                values: [
                    "renamer.profiles",
                    "appearance.theme",
                    "general.language",
                    "general.locale",
                    "subtitles.language",
                    "subtitles.forced",
                    "subtitles.sdh",
                    "player.path",
                    "providers.api-key",
                    "metadata.nfo-collection-folder",
                ]
                .into_iter()
                .map(|k| (k.to_owned(), json!(text)))
                .collect(),
            })
            .unwrap()
    };
    save("first");
    let name = recovery.create().unwrap();
    db.write(|tx| {
        tx.execute("INSERT INTO item(kind,title) VALUES ('show','added')", [])?;
        Ok(())
    })
    .unwrap();
    drop(db);
    let report = recovery.verify(&name).unwrap();
    assert_eq!(report.settings, Some(7));
    save("second");
    let selection = recovery::Selection {
        name,
        digest: report.digest,
        scope: recovery::Scope::Profiles,
    };
    recovery.restore(&owner, &selection).unwrap();
    let saved = settings.load::<AppSettings>().settings.values;
    assert_eq!(saved["renamer.profiles"], "first");
    assert_eq!(saved["appearance.theme"], "second");
    for key in [
        "general.language",
        "general.locale",
        "subtitles.language",
        "subtitles.forced",
        "subtitles.sdh",
    ] {
        assert_eq!(saved[key], "second");
    }
    recovery
        .restore(
            &owner,
            &recovery::Selection {
                scope: recovery::Scope::Settings,
                ..selection
            },
        )
        .unwrap();
    let saved = settings.load::<AppSettings>().settings.values;
    assert_eq!(saved["appearance.theme"], "first");
    for key in [
        "general.language",
        "general.locale",
        "subtitles.language",
        "subtitles.forced",
        "subtitles.sdh",
    ] {
        assert_eq!(saved[key], "first");
    }
    assert_eq!(saved["player.path"], "second");
    assert_eq!(saved["providers.api-key"], "second");
    assert_eq!(saved["metadata.nfo-collection-folder"], "second");
    let current = rusqlite::Connection::open(root.join("library.db")).unwrap();
    assert_eq!(
        current
            .query_row("SELECT title FROM item", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "added"
    );
}

#[test]
fn protected_exports_authenticate_before_import_and_never_overwrite() {
    let f = Fixture::new();
    let source = f.backups.recovery();
    let name = source.create().unwrap();
    let path = f._dir.path().join("portable.cvenc");
    let password = b"test passphrase value";
    source.export(&name, &path, password).unwrap();
    let transfer = std::fs::read(&path).unwrap();
    assert!(!transfer.starts_with(b"SQLite"));
    assert!(source.export(&name, &path, password).is_err());
    let other = tempfile::tempdir().unwrap();
    let target = recovery::Recovery::new(other.path());
    assert!(
        target
            .import(&path, Some(b"test wrong passphrase"))
            .is_err()
    );
    let mut corrupt = transfer.clone();
    *corrupt.last_mut().unwrap() ^= 1;
    std::fs::write(&path, corrupt).unwrap();
    assert!(target.import(&path, Some(password)).is_err());
    assert!(target.status().unwrap().copies.is_empty());
    std::fs::write(&path, transfer).unwrap();
    let imported = target.import(&path, Some(password)).unwrap();
    assert_eq!(
        target.verify(&imported).unwrap().digest,
        source.verify(&name).unwrap().digest
    );
}

#[test]
fn a_reviewed_daily_copy_survives_retention_while_new_backups_continue() {
    let f = Fixture::new();
    let recovery = f.backups.recovery();
    recovery.configure(1, 1, None).unwrap();
    let BackupCheck::Written(path) = f.backups.check() else {
        panic!("missing first snapshot")
    };
    let name = path.file_name().unwrap().to_string_lossy().into_owned();
    let digest = recovery.verify(&name).unwrap().digest;
    recovery
        .schedule(&recovery::Selection {
            name,
            digest,
            scope: recovery::Scope::Library,
        })
        .unwrap();
    f.later(25 * HOUR);
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    assert_eq!(f.files().len(), 2);
    assert!(path.exists());
    recovery.cancel().unwrap();
    f.later(25 * HOUR);
    assert!(matches!(f.backups.check(), BackupCheck::Written(_)));
    assert_eq!(f.files().len(), 1);
    assert!(!path.exists());
}

#[test]
fn portable_import_migrates_a_populated_base_schema_only_in_scratch() {
    let root = tempfile::tempdir().unwrap();
    let owner = crate::owner::acquire(root.path(), "cli").unwrap().unwrap();
    let source = root.path().join("old.db");
    {
        let db = rusqlite::Connection::open(&source).unwrap();
        db.execute_batch(cv_db::schema::BASE_SCHEMA).unwrap();
        db.pragma_update(None, "user_version", cv_db::schema::BASE_VERSION)
            .unwrap();
        db.execute(
            "INSERT INTO item(kind,title) VALUES ('movie','Old title')",
            [],
        )
        .unwrap();
    }
    let before = std::fs::read(&source).unwrap();
    let store = recovery::Recovery::new(root.path());
    let name = store.import(&source, None).unwrap();
    let report = store.verify(&name).unwrap();
    assert_eq!(
        (report.schema, report.items),
        (cv_db::schema::BASE_VERSION, 1)
    );
    assert!(!root.path().join("library.db").exists());
    store
        .restore(
            &owner,
            &recovery::Selection {
                name,
                digest: report.digest,
                scope: recovery::Scope::Library,
            },
        )
        .unwrap();
    let after = Database::open(root.path().join("library.db")).unwrap();
    assert_eq!(after.schema_version().unwrap(), cv_db::SCHEMA_VERSION);
    assert_eq!(std::fs::read(source).unwrap(), before);
}

#[cfg(unix)]
#[test]
fn manual_and_imported_backups_are_private() {
    use std::os::unix::fs::PermissionsExt;
    let f = Fixture::new();
    let recovery = f.backups.recovery();
    recovery.configure(1, 2, Some(f._dir.path())).unwrap();
    let dir = recovery.status().unwrap().directory;
    let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode(&dir), 0o700);
    let manual = dir.join(recovery.create().unwrap());
    assert_eq!(mode(&manual), 0o600);
    let imported = dir.join(recovery.import(&manual, None).unwrap());
    assert_eq!(mode(&imported), 0o600);
}

#[test]
fn missing_backup_drive_allows_cancellation_and_reconfiguration() {
    let f = Fixture::new();
    let recovery = f.backups.recovery();
    recovery.configure(2, 3, Some(f._dir.path())).unwrap();
    let dir = recovery.status().unwrap().directory;
    let name = recovery.create().unwrap();
    let digest = recovery.verify(&name).unwrap().digest;
    recovery
        .schedule(&recovery::Selection {
            name,
            digest,
            scope: recovery::Scope::Library,
        })
        .unwrap();
    std::fs::rename(&dir, dir.with_file_name("offline")).unwrap();
    assert!(recovery.create().is_err());
    let status = recovery.status().unwrap();
    assert!(status.unavailable);
    assert_eq!(status.directory, dir);
    assert!(status.pending.is_some());
    assert!(status.copies.is_empty());
    assert!(!dir.exists());
    recovery.cancel().unwrap();
    recovery
        .configure(2, 3, Some(std::path::Path::new("")))
        .unwrap();
    assert!(recovery.create().is_ok());
}
