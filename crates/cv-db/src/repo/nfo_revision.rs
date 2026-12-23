//! The last content observed by the NFO reader or writer at each normalized path.
use crate::DbResult;
use rusqlite::{Connection, OptionalExtension, params};

pub fn get(conn: &Connection, path: &str) -> DbResult<Option<String>> {
    Ok(conn
        .prepare_cached("SELECT digest FROM nfo_revision WHERE path = ?1")?
        .query_row([path], |row| row.get(0))
        .optional()?)
}

pub fn set(conn: &Connection, path: &str, digest: Option<&str>) -> DbResult<()> {
    match digest {
        Some(value) => conn.prepare_cached(
            "INSERT INTO nfo_revision(path,digest) VALUES (?1,?2) \
             ON CONFLICT(path) DO UPDATE SET digest=excluded.digest WHERE digest <> excluded.digest"
        )?.execute(params![path,value])?,
        None => conn.prepare_cached("DELETE FROM nfo_revision WHERE path = ?1")?.execute([path])?,
    };
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::{self, MIGRATIONS};

    #[test]
    fn upgrading_leaves_existing_sidecars_untracked_until_observed() {
        let mut conn = Connection::open_in_memory().unwrap();
        let previous = MIGRATIONS
            .iter()
            .take_while(|m| m.version < 110)
            .copied()
            .collect::<Vec<_>>();
        schema::migrate_with(&mut conn, &previous).unwrap();
        assert_eq!(schema::current_version(&conn).unwrap(), 109);
        schema::migrate(&mut conn).unwrap();
        let path = "Movies/Heat.nfo";
        assert_eq!(get(&conn, path).unwrap(), None);
        set(&conn, path, Some("first")).unwrap();
        set(&conn, path, Some("second")).unwrap();
        assert_eq!(get(&conn, path).unwrap().as_deref(), Some("second"));
        set(&conn, path, None).unwrap();
        assert_eq!(get(&conn, path).unwrap(), None);
    }
}
