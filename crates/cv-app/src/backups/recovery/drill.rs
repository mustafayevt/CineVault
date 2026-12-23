//! Exercise migrations on a private copy. No SQL or media observations use an open live writer.
use super::*;

pub(super) struct Drill {
    _temp: tempfile::TempDir,
    pub path: PathBuf,
    pub report: Report,
    pub preferences: Option<AppSettings>,
}

impl Recovery<'_> {
    pub(super) fn reviewed(&self, selection: &Selection) -> Result<Drill> {
        let drill = self.drill(&self.selected(&selection.name)?, false)?;
        if drill.report.digest != selection.digest {
            return Err(Invalid("The backup has changed. Verify it again."));
        }
        if selection.scope != Scope::Library && drill.preferences.is_none() {
            return Err(Invalid("This backup contains only the library."));
        }
        Ok(drill)
    }

    pub(super) fn drill(&self, source: &Path, inspect_files: bool) -> Result<Drill> {
        let temp = private_dir(self.root, ".trial-")?;
        let path = temp.path().join("trial.db");
        let copied = io::copy(
            &mut File::open(source)?.take(MAX_COPY + 1),
            &mut private_file(&path)?,
        )?;
        if copied == 0 || copied > MAX_COPY {
            return Err(Invalid("Select a backup up to 16 GiB."));
        }
        let mut hash = Sha256::new();
        let mut file = File::open(&path)?;
        let mut buffer = [0u8; 32 * 1024];
        loop {
            let read = file.read(&mut buffer)?;
            if read == 0 {
                break;
            }
            hash.update(&buffer[..read]);
        }
        let digest = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        let mut db = Connection::open(&path)?;
        db.pragma_update(None, "trusted_schema", false)?;
        let schema = cv_db::schema::current_version(&db)?;
        if !(cv_db::schema::BASE_VERSION..=cv_db::SCHEMA_VERSION).contains(&schema) {
            return Err(Invalid(
                "This library schema is incompatible with this version of CineVault.",
            ));
        }
        let preferences = extract(&db)?;
        cv_db::schema::migrate(&mut db)?;
        let mut reference = Connection::open_in_memory()?;
        cv_db::schema::migrate(&mut reference)?;
        if definition(&db)? != definition(&reference)? {
            return Err(Invalid(
                "This database does not match the CineVault library schema.",
            ));
        }
        let integrity: String = db.pragma_query_value(None, "integrity_check", |r| r.get(0))?;
        if integrity != "ok" || db.prepare("PRAGMA foreign_key_check")?.exists([])? {
            return Err(Invalid("The backup failed the database integrity check."));
        }
        let mut report = Report {
            digest,
            schema,
            settings: preferences.as_ref().map(|s| s.values.len() as u32),
            items: db.query_row("SELECT count(*) FROM item", [], |r| r.get::<_, i64>(0))? as u64,
            ..Report::default()
        };
        // On restart a queued task could write to media that has moved since the snapshot.
        report.canceled_jobs = db.execute(
            "UPDATE job SET state='canceled' WHERE state IN ('queued','running','paused')",
            [],
        )? as u64;
        // Recovery also offers stopped moves, interrupted legacy rename steps and
        // unfinished titles whose last individual step already completed. Retire
        // those instructions only in this trial copy. Keep completed actions for Undo.
        db.execute(
            "UPDATE rename_journal SET state='failed', error='Canceled during restore'
             WHERE state='planned'
                OR (state='failed' AND (instr(error, ?1)=1 OR error=?2))",
            [
                crate::library_ops::STOPPED_PREFIX,
                cv_rename::exec::INTERRUPTED,
            ],
        )?;
        db.execute(
            "UPDATE rename_item_mark SET state='abandoned',
                    finished_ms=CAST(unixepoch('subsec') * 1000 AS INTEGER)
             WHERE state IN ('running','unfinished')",
            [],
        )?;
        if inspect_files {
            compare_files(&db, &mut report)?;
        }
        db.close().map_err(|(_, error)| error)?;
        Ok(Drill {
            _temp: temp,
            path,
            report,
            preferences,
        })
    }
}

fn definition(db: &Connection) -> Result<Vec<(String, String)>> {
    let mut query=db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name")?;
    let records = query.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(records.collect::<rusqlite::Result<_>>()?)
}

fn extract(db: &Connection) -> Result<Option<AppSettings>> {
    if !db
        .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='cv_portable_preferences' AND type='table'",
        )?
        .exists([])?
    {
        return Ok(None);
    }
    let text: String = db.query_row(
        "SELECT data FROM cv_portable_preferences WHERE length(CAST(data AS BLOB)) <= ?1",
        [MAX_SETTINGS as i64],
        |r| r.get(0),
    )?;
    let settings: AppSettings = serde_json::from_str(&text)?;
    for (key, value) in &settings.values {
        if !portable(key)
            || key.len() > crate::app_settings::MAX_KEY_LEN
            || serde_json::to_vec(value)?.len() > crate::app_settings::MAX_VALUE_BYTES
        {
            return Err(Invalid(
                "This copy contains invalid or non-portable settings.",
            ));
        }
    }
    db.execute_batch("DROP TABLE cv_portable_preferences")?;
    Ok(Some(settings))
}

fn compare_files(db: &Connection, report: &mut Report) -> Result<()> {
    let mut statement = db.prepare(
        "SELECT DISTINCT directory,filename,size_bytes FROM media_file WHERE filename<>''",
    )?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let directory: String = row.get(0)?;
        let name: String = row.get(1)?;
        let bytes: i64 = row.get(2)?;
        let path = Path::new(&directory).join(&name);
        report.files += 1;
        if !Path::new(&directory).is_absolute()
            || Path::new(&name)
                .file_name()
                .is_none_or(|part| part != name.as_str())
        {
            report.inaccessible += 1;
        } else {
            match fs::metadata(&path) {
                Ok(meta) if !meta.is_file() => report.inaccessible += 1,
                Ok(meta) if bytes > 0 && meta.len() != bytes as u64 => report.changed += 1,
                Ok(_) => continue,
                Err(error) if error.kind() == io::ErrorKind::NotFound => report.missing += 1,
                Err(_) => report.inaccessible += 1,
            }
        }
        if report.examples.len() < 10 {
            report
                .examples
                .push(path.to_string_lossy().chars().take(500).collect());
        }
    }
    Ok(())
}
