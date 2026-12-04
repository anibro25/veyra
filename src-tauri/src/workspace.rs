//! Annotation layer, canvases, saved signatures and link lookups.
//! Annotation and canvas payloads are JSON written by the front end.

use crate::db::{self, Db};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// ---------------------------------------------------------------- annotations

#[derive(Deserialize)]
pub struct AnnotationIn {
    pub id: String,
    pub page: i64,
    pub kind: String,
    pub data: String,
}

#[tauri::command]
pub fn list_annotations(db: State<'_, Db>, path: String) -> CmdResult<Vec<String>> {
    let conn = db.0.lock().map_err(err)?;
    let Some(doc_id) = db::document_id(&conn, &path).map_err(err)? else {
        return Ok(Vec::new());
    };
    let mut stmt = conn
        .prepare("SELECT data FROM annotations WHERE document_id = ?1 ORDER BY page, updated")
        .map_err(err)?;
    let rows = stmt
        .query_map(params![doc_id], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}

/// Applies a batch of annotation changes atomically.
#[tauri::command]
pub fn save_annotations(
    db: State<'_, Db>,
    path: String,
    upserts: Vec<AnnotationIn>,
    deletes: Vec<String>,
) -> CmdResult<()> {
    let mut conn = db.0.lock().map_err(err)?;
    let doc_id = db::document_id(&conn, &path)
        .map_err(err)?
        .ok_or_else(|| "Document is not in the library yet".to_string())?;
    let now = db::now_ms();
    let tx = conn.transaction().map_err(err)?;
    for id in &deletes {
        tx.execute("DELETE FROM annotations WHERE id = ?1", params![id])
            .map_err(err)?;
    }
    for a in &upserts {
        tx.execute(
            "INSERT INTO annotations (id, document_id, page, kind, data, updated)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET document_id = excluded.document_id,
                page = excluded.page, kind = excluded.kind, data = excluded.data,
                updated = excluded.updated",
            params![a.id, doc_id, a.page, a.kind, a.data, now],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(())
}

/// Copies every annotation and bookmark of one document to another (used by Save As).
#[tauri::command]
pub fn copy_document_layer(db: State<'_, Db>, from: String, to: String) -> CmdResult<()> {
    let mut conn = db.0.lock().map_err(err)?;
    let (Some(src), Some(dst)) = (
        db::document_id(&conn, &from).map_err(err)?,
        db::document_id(&conn, &to).map_err(err)?,
    ) else {
        return Err("Both documents must be in the library".into());
    };
    if src == dst {
        return Ok(());
    }
    let tx = conn.transaction().map_err(err)?;
    let rows: Vec<(String, i64, String, String)> = {
        let mut stmt = tx
            .prepare("SELECT id, page, kind, data FROM annotations WHERE document_id = ?1")
            .map_err(err)?;
        let mapped = stmt
            .query_map(params![src], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .map_err(err)?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(err)?
    };
    let now = db::now_ms();
    for (id, page, kind, data) in rows {
        // New ids keep both layers independent; the JSON id is rewritten to match.
        let new_id = format!("{id}-c{now}");
        let data = data.replacen(&format!("\"id\":\"{id}\""), &format!("\"id\":\"{new_id}\""), 1);
        tx.execute(
            "INSERT INTO annotations (id, document_id, page, kind, data, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![new_id, dst, page, kind, data, now],
        )
        .map_err(err)?;
    }
    tx.execute(
        "INSERT INTO bookmarks (document_id, page, label, created)
         SELECT ?2, page, label, created FROM bookmarks WHERE document_id = ?1",
        params![src, dst],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    pub source: String,
    pub source_id: String,
    pub title: String,
    pub page: Option<i64>,
    pub data: String,
}

/// Finds notes (annotation comments and canvases) that contain `needle`
/// — the encoded `file=` parameter of a veyra:// link.
#[tauri::command]
pub fn find_backlinks(db: State<'_, Db>, needle: String) -> CmdResult<Vec<Backlink>> {
    if needle.len() < 8 {
        return Ok(Vec::new());
    }
    let conn = db.0.lock().map_err(err)?;
    let mut out = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT d.path, COALESCE(d.title, d.name), a.page, a.data FROM annotations a
                 JOIN documents d ON d.id = a.document_id
                 WHERE instr(a.data, ?1) > 0 LIMIT 200",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![needle], |r| {
                Ok(Backlink {
                    source: "document".into(),
                    source_id: r.get(0)?,
                    title: r.get(1)?,
                    page: Some(r.get(2)?),
                    data: r.get(3)?,
                })
            })
            .map_err(err)?;
        for row in rows {
            out.push(row.map_err(err)?);
        }
    }
    {
        let mut stmt = conn
            .prepare("SELECT id, name, data FROM canvases WHERE instr(data, ?1) > 0 LIMIT 100")
            .map_err(err)?;
        let rows = stmt
            .query_map(params![needle], |r| {
                Ok(Backlink {
                    source: "canvas".into(),
                    source_id: r.get(0)?,
                    title: r.get(1)?,
                    page: None,
                    data: r.get(2)?,
                })
            })
            .map_err(err)?;
        for row in rows {
            out.push(row.map_err(err)?);
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------- canvases

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasMeta {
    pub id: String,
    pub name: String,
    pub created: i64,
    pub updated: i64,
}

#[tauri::command]
pub fn list_canvases(db: State<'_, Db>) -> CmdResult<Vec<CanvasMeta>> {
    let conn = db.0.lock().map_err(err)?;
    let mut stmt = conn
        .prepare("SELECT id, name, created, updated FROM canvases ORDER BY updated DESC")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CanvasMeta {
                id: r.get(0)?,
                name: r.get(1)?,
                created: r.get(2)?,
                updated: r.get(3)?,
            })
        })
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}

#[tauri::command]
pub fn get_canvas(db: State<'_, Db>, id: String) -> CmdResult<Option<String>> {
    let conn = db.0.lock().map_err(err)?;
    conn.query_row("SELECT data FROM canvases WHERE id = ?1", params![id], |r| r.get(0))
        .optional()
        .map_err(err)
}

#[tauri::command]
pub fn save_canvas(db: State<'_, Db>, id: String, name: String, data: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    let now = db::now_ms();
    conn.execute(
        "INSERT INTO canvases (id, name, data, created, updated) VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated = excluded.updated",
        params![id, name, data, now],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_canvas(db: State<'_, Db>, id: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute("DELETE FROM canvases WHERE id = ?1", params![id])
        .map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- signatures

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignatureRow {
    pub id: String,
    pub name: String,
    pub data: String,
    pub created: i64,
}

#[tauri::command]
pub fn list_signatures(db: State<'_, Db>) -> CmdResult<Vec<SignatureRow>> {
    let conn = db.0.lock().map_err(err)?;
    let mut stmt = conn
        .prepare("SELECT id, name, data, created FROM signatures ORDER BY created DESC")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(SignatureRow {
                id: r.get(0)?,
                name: r.get(1)?,
                data: r.get(2)?,
                created: r.get(3)?,
            })
        })
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}

#[tauri::command]
pub fn add_signature(db: State<'_, Db>, id: String, name: String, data: String) -> CmdResult<()> {
    if data.len() > 2_000_000 {
        return Err("Signature image is too large".into());
    }
    let conn = db.0.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO signatures (id, name, data, created) VALUES (?1, ?2, ?3, ?4)",
        params![id, name, data, db::now_ms()],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_signature(db: State<'_, Db>, id: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute("DELETE FROM signatures WHERE id = ?1", params![id])
        .map_err(err)?;
    Ok(())
}
