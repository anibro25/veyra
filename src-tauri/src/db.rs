//! Local SQLite storage: settings, recent documents, reading positions,
//! bookmarks and session state. Documents themselves are never copied in;
//! only file references and small metadata (plus a tiny cover thumbnail).

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

pub struct Db(pub Mutex<Connection>);

/// Each entry is applied once, in order, inside a transaction.
/// `PRAGMA user_version` records how many have been applied.
const MIGRATIONS: &[&str] = &[r#"
CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE documents (
    id          INTEGER PRIMARY KEY,
    path        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    kind        TEXT NOT NULL,
    title       TEXT,
    size        INTEGER NOT NULL DEFAULT 0,
    modified    INTEGER,
    page_count  INTEGER,
    last_opened INTEGER NOT NULL,
    open_count  INTEGER NOT NULL DEFAULT 0,
    view_state  TEXT,
    progress    REAL,
    pinned      INTEGER NOT NULL DEFAULT 0,
    favourite   INTEGER NOT NULL DEFAULT 0,
    thumbnail   TEXT
);
CREATE INDEX idx_documents_last_opened ON documents(last_opened DESC);

CREATE TABLE bookmarks (
    id          INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page        INTEGER NOT NULL,
    label       TEXT NOT NULL,
    created     INTEGER NOT NULL
);
CREATE INDEX idx_bookmarks_document ON bookmarks(document_id, page);

CREATE TABLE session (
    id    INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL,
    saved INTEGER NOT NULL
);
"#,
r#"
CREATE TABLE annotations (
    id          TEXT PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page        INTEGER NOT NULL,
    kind        TEXT NOT NULL,
    data        TEXT NOT NULL,
    updated     INTEGER NOT NULL
);
CREATE INDEX idx_annotations_document ON annotations(document_id, page);

CREATE TABLE canvases (
    id      TEXT PRIMARY KEY,
    name    TEXT NOT NULL,
    data    TEXT NOT NULL,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL
);

CREATE TABLE signatures (
    id      TEXT PRIMARY KEY,
    name    TEXT NOT NULL,
    data    TEXT NOT NULL,
    created INTEGER NOT NULL
);
"#, r#"
CREATE TABLE music_playlists (
    id      TEXT PRIMARY KEY,
    name    TEXT NOT NULL,
    data    TEXT NOT NULL,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL
);
"#];

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let mut conn = Connection::open(path)?;
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
    conn.pragma_update(None, "foreign_keys", true)?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    migrate(&mut conn)?;
    Ok(conn)
}

fn migrate(conn: &mut Connection) -> rusqlite::Result<()> {
    let applied: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(applied.max(0) as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", (index + 1) as i64)?;
        tx.commit()?;
    }
    Ok(())
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DocumentRow {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub kind: String,
    pub title: Option<String>,
    pub size: i64,
    pub modified: Option<i64>,
    pub page_count: Option<i64>,
    pub last_opened: i64,
    pub open_count: i64,
    pub view_state: Option<String>,
    pub progress: Option<f64>,
    pub pinned: bool,
    pub favourite: bool,
    pub thumbnail: Option<String>,
    pub exists: bool,
}

pub const DOC_COLUMNS: &str = "id, path, name, kind, title, size, modified, page_count, last_opened, \
     open_count, view_state, progress, pinned, favourite, thumbnail";

pub fn row_to_document(row: &Row<'_>) -> rusqlite::Result<DocumentRow> {
    let path: String = row.get(1)?;
    let exists = Path::new(&path).is_file();
    Ok(DocumentRow {
        id: row.get(0)?,
        path,
        name: row.get(2)?,
        kind: row.get(3)?,
        title: row.get(4)?,
        size: row.get(5)?,
        modified: row.get(6)?,
        page_count: row.get(7)?,
        last_opened: row.get(8)?,
        open_count: row.get(9)?,
        view_state: row.get(10)?,
        progress: row.get(11)?,
        pinned: row.get::<_, i64>(12)? != 0,
        favourite: row.get::<_, i64>(13)? != 0,
        thumbnail: row.get(14)?,
        exists,
    })
}

pub fn get_document(conn: &Connection, path: &str) -> rusqlite::Result<Option<DocumentRow>> {
    conn.query_row(
        &format!("SELECT {DOC_COLUMNS} FROM documents WHERE path = ?1"),
        params![path],
        row_to_document,
    )
    .optional()
}

pub fn document_id(conn: &Connection, path: &str) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT id FROM documents WHERE path = ?1",
        params![path],
        |r| r.get(0),
    )
    .optional()
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkRow {
    pub id: i64,
    pub page: i64,
    pub label: String,
    pub created: i64,
}
