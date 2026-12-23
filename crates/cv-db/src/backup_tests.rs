//! Tests of the daily backups: a verified copy under the day's name, nothing left behind by a
//! failure, and retention that touches only the exact daily names.

use std::path::Path;

use chrono::NaiveDate;
use rusqlite::Connection;
use tempfile::TempDir;

use crate::backup::{self, KEEP};
use crate::migrate::PRE_MIGRATION_DIR;
use crate::{Database, DbError, SCHEMA_VERSION, schema};

fn day(d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 11, d).unwrap()
}

/// A library holding `titles` movies, and its backups folder.
fn library(titles: &[&str]) -> (TempDir, Database, std::path::PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let db = Database::open(dir.path().join("library.db")).unwrap();
    for title in titles {
        insert(&db, title);
    }
    let backups = dir.path().join(backup::BACKUPS_DIR);
    (dir, db, backups)
}

fn insert(db: &Database, title: &str) {
    let title = title.to_owned();
    db.write(move |tx| {
        tx.execute(
            "INSERT INTO item (kind, title) VALUES ('movie', ?1)",
            [title],
        )?;
        Ok(())
    })
    .unwrap();
}

fn titles(path: &Path) -> Vec<String> {
    let conn = Connection::open(path).unwrap();
    let mut stmt = conn.prepare("SELECT title FROM item ORDER BY id").unwrap();
    stmt.query_map([], |r| r.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn daily_names_are_matched_exactly() {
    assert_eq!(backup::file_name(day(2)), "library-2026-11-02.db");
    assert!(backup::is_daily_name("library-2026-11-02.db"));
    for other in [
        "library-2026-11-2.db",
        "library-2026-11-02.db.partial",
        "library-2026-11-02.db-wal",
        "library-before-restore.db",
        "library.db",
        "Library-2026-11-02.db",
        "library-2026_11_02.db",
    ] {
        assert!(!backup::is_daily_name(other), "{other}");
    }
}

#[test]
fn a_backup_holds_the_library_and_its_version() {
    let (_dir, db, backups) = library(&["Alien", "Heat"]);
    let path = backup::write(&db, &backups, day(2)).unwrap();
    assert_eq!(path, backups.join("library-2026-11-02.db"));
    assert_eq!(titles(&path), ["Alien", "Heat"]);
    let conn = Connection::open(&path).unwrap();
    assert_eq!(schema::current_version(&conn).unwrap(), SCHEMA_VERSION);
    drop(conn);
    assert_eq!(names(&backups), ["library-2026-11-02.db"]);
    assert!(backup::newest(&backups).unwrap().is_some());
    // It opens as a library.
    let restored = Database::open(&path).unwrap();
    assert_eq!(restored.schema_version().unwrap(), SCHEMA_VERSION);
}

#[test]
fn writes_go_on_while_a_backup_is_written() {
    let (_dir, db, backups) = library(&["Alien"]);
    let db = std::sync::Arc::new(db);
    let copier = {
        let db = std::sync::Arc::clone(&db);
        let backups = backups.clone();
        std::thread::spawn(move || {
            for _ in 0..5 {
                backup::write(&db, &backups, day(2)).unwrap();
            }
        })
    };
    for i in 0..50 {
        insert(&db, &format!("Title {i}"));
    }
    copier.join().unwrap();
    assert_eq!(db.read(|c| Ok(titles_in(c))).unwrap(), 51);
    let copied = titles(&backups.join("library-2026-11-02.db")).len();
    assert!((1..=51).contains(&copied), "{copied}");
}

fn titles_in(conn: &Connection) -> i64 {
    conn.query_row("SELECT count(*) FROM item", [], |r| r.get(0))
        .unwrap()
}

#[test]
fn a_stale_partial_is_removed_and_a_same_day_backup_replaced() {
    let (_dir, db, backups) = library(&["Alien"]);
    backup::write(&db, &backups, day(2)).unwrap();
    insert(&db, "Heat");
    std::fs::write(backups.join("library-2026-11-01.db.partial"), b"half").unwrap();
    std::fs::write(backups.join("notes.partial"), b"mine").unwrap();
    backup::write(&db, &backups, day(2)).unwrap();
    assert_eq!(
        titles(&backups.join("library-2026-11-02.db")),
        ["Alien", "Heat"]
    );
    assert_eq!(names(&backups), ["library-2026-11-02.db", "notes.partial"]);
}

#[test]
fn a_copy_that_fails_its_check_leaves_nothing() {
    let (_dir, db, backups) = library(&["Alien"]);
    backup::write(&db, &backups, day(1)).unwrap();
    let error = backup::write_checked(&db, &backups, day(2), |_| {
        Err(DbError::Backup("integrity `damaged`".into()))
    })
    .unwrap_err();
    assert!(matches!(error, DbError::Backup(_)), "{error}");
    assert_eq!(names(&backups), ["library-2026-11-01.db"]);
}

#[test]
fn verification_needs_the_same_version() {
    let (_dir, db, backups) = library(&["Alien"]);
    let path = backup::write(&db, &backups, day(2)).unwrap();
    backup::verify(&path, SCHEMA_VERSION).unwrap();
    assert!(backup::verify(&path, SCHEMA_VERSION + 1).is_err());
}

#[test]
fn pruning_keeps_the_newest_seven_and_everything_else() {
    let dir = tempfile::tempdir().unwrap();
    let backups = dir.path().join(backup::BACKUPS_DIR);
    let pre_migration = dir.path().join(PRE_MIGRATION_DIR);
    std::fs::create_dir_all(&pre_migration).unwrap();
    std::fs::write(pre_migration.join("library-2026-10-01.db"), b"snapshot").unwrap();
    for d in 1..=9 {
        std::fs::write(backups.join(backup::file_name(day(d))), b"copy").unwrap();
    }
    std::fs::write(backups.join("library-2026-10-01.db.partial"), b"half").unwrap();
    std::fs::write(backups.join("library-before-restore.db"), b"mine").unwrap();

    assert_eq!(backup::prune(&backups, KEEP).unwrap(), 2);
    let mut expected: Vec<String> = (3..=9).map(|d| backup::file_name(day(d))).collect();
    expected.extend([
        "library-2026-10-01.db.partial".to_owned(),
        "library-before-restore.db".to_owned(),
        "pre-migration".to_owned(),
    ]);
    expected.sort();
    assert_eq!(names(&backups), expected);
    assert_eq!(names(&pre_migration), ["library-2026-10-01.db"]);
    // Nothing more to remove.
    assert_eq!(backup::prune(&backups, KEEP).unwrap(), 0);
}

#[test]
fn a_missing_folder_has_no_backup() {
    let dir = tempfile::tempdir().unwrap();
    let backups = dir.path().join("backups");
    assert_eq!(backup::newest(&backups).unwrap(), None);
    assert_eq!(backup::prune(&backups, KEEP).unwrap(), 0);
}

#[cfg(unix)]
#[test]
fn daily_backups_never_follow_an_existing_partial_symlink() {
    let (dir, db, backups) = library(&["Private"]);
    std::fs::create_dir_all(&backups).unwrap();
    let victim = dir.path().join("empty.txt");
    std::fs::write(&victim, b"").unwrap();
    let link = backups.join("library-2026-11-02.db.partial");
    std::os::unix::fs::symlink(&victim, &link).unwrap();
    assert!(backup::write(&db, &backups, day(2)).is_err());
    assert_eq!(std::fs::metadata(victim).unwrap().len(), 0);
    assert!(link.is_symlink());
}
