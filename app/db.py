"""SQLite persistence layer for ChelvaSmart conversations, documents, and settings."""

from __future__ import annotations

import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Iterator

from app.config import DB_PATH, default_settings


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'funding',
                lang TEXT NOT NULL DEFAULT 'en',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                lang TEXT NOT NULL DEFAULT 'en',
                provider TEXT NOT NULL DEFAULT '',
                tools_used TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL,
                FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                filename TEXT NOT NULL,
                content_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                stored_path TEXT NOT NULL,
                char_count INTEGER NOT NULL,
                chunk_count INTEGER NOT NULL,
                summary_preview TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS document_chunks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                doc_id TEXT NOT NULL,
                chunk_index INTEGER NOT NULL,
                content TEXT NOT NULL,
                FOREIGN KEY (doc_id) REFERENCES documents(id) ON DELETE CASCADE
            );
            """
        )
        defaults = default_settings()
        for key, value in defaults.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, value),
            )


# ---------- Settings ----------

def get_settings() -> dict[str, str]:
    merged = default_settings()
    with get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
        for row in rows:
            merged[row["key"]] = row["value"]
    return merged


def update_settings(updates: dict[str, str]) -> dict[str, str]:
    if not updates:
        return get_settings()
    with get_conn() as conn:
        for key, value in updates.items():
            conn.execute(
                """
                INSERT INTO settings (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (key, str(value)),
            )
    return get_settings()


# ---------- Conversations & Messages ----------

def create_conversation(title: str = "New Chat", mode: str = "funding", lang: str = "en") -> dict:
    cid = uuid.uuid4().hex[:12]
    now = _now()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO conversations (id, title, mode, lang, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (cid, title.strip() or "New Chat", mode, lang, now, now),
        )
    return {
        "id": cid,
        "title": title.strip() or "New Chat",
        "mode": mode,
        "lang": lang,
        "created_at": now,
        "updated_at": now,
        "messages": [],
    }


def list_conversations(limit: int = 100) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT c.id, c.title, c.mode, c.lang, c.created_at, c.updated_at,
                   COUNT(m.id) AS message_count
            FROM conversations c
            LEFT JOIN messages m ON m.conversation_id = c.id
            GROUP BY c.id
            ORDER BY c.updated_at DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_conversation(conversation_id: str) -> dict | None:
    with get_conn() as conn:
        conv = conn.execute(
            "SELECT * FROM conversations WHERE id = ?", (conversation_id,)
        ).fetchone()
        if not conv:
            return None
        msgs = conn.execute(
            "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC",
            (conversation_id,),
        ).fetchall()
    data = dict(conv)
    formatted = []
    for m in msgs:
        item = dict(m)
        try:
            item["tools_used"] = json.loads(item.get("tools_used") or "[]")
        except json.JSONDecodeError:
            item["tools_used"] = []
        formatted.append(item)
    data["messages"] = formatted
    return data


def update_conversation(
    conversation_id: str,
    title: str | None = None,
    mode: str | None = None,
    lang: str | None = None,
) -> dict | None:
    existing = get_conversation(conversation_id)
    if not existing:
        return None
    new_title = title.strip() if title and title.strip() else existing["title"]
    new_mode = mode if mode else existing["mode"]
    new_lang = lang if lang else existing["lang"]
    now = _now()
    with get_conn() as conn:
        conn.execute(
            "UPDATE conversations SET title = ?, mode = ?, lang = ?, updated_at = ? WHERE id = ?",
            (new_title, new_mode, new_lang, now, conversation_id),
        )
    return get_conversation(conversation_id)


def delete_conversation(conversation_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
        return cur.rowcount > 0


def add_message(
    conversation_id: str,
    role: str,
    content: str,
    lang: str = "en",
    provider: str = "",
    tools_used: list[dict] | None = None,
) -> dict:
    mid = uuid.uuid4().hex[:12]
    now = _now()
    tools_json = json.dumps(tools_used or [], ensure_ascii=False)
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO messages (id, conversation_id, role, content, lang, provider, tools_used, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (mid, conversation_id, role, content, lang, provider, tools_json, now),
        )
        conn.execute(
            "UPDATE conversations SET updated_at = ? WHERE id = ?",
            (now, conversation_id),
        )
    return {
        "id": mid,
        "conversation_id": conversation_id,
        "role": role,
        "content": content,
        "lang": lang,
        "provider": provider,
        "tools_used": tools_used or [],
        "created_at": now,
    }


# ---------- Documents ----------

def save_document(
    doc_id: str,
    filename: str,
    content_type: str,
    size_bytes: int,
    stored_path: str,
    char_count: int,
    chunks: list[str],
    summary_preview: str,
) -> dict:
    now = _now()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO documents (
                id, filename, content_type, size_bytes, stored_path,
                char_count, chunk_count, summary_preview, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                doc_id,
                filename,
                content_type,
                size_bytes,
                stored_path,
                char_count,
                len(chunks),
                summary_preview,
                now,
            ),
        )
        for idx, chunk in enumerate(chunks):
            conn.execute(
                "INSERT INTO document_chunks (doc_id, chunk_index, content) VALUES (?, ?, ?)",
                (doc_id, idx, chunk),
            )
    return {
        "id": doc_id,
        "filename": filename,
        "content_type": content_type,
        "size_bytes": size_bytes,
        "char_count": char_count,
        "chunk_count": len(chunks),
        "summary_preview": summary_preview,
        "created_at": now,
    }


def list_documents() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, filename, content_type, size_bytes, char_count, chunk_count, summary_preview, created_at
            FROM documents
            ORDER BY created_at DESC
            """
        ).fetchall()
    return [dict(r) for r in rows]


def get_document(doc_id: str) -> dict | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    return dict(row) if row else None


def delete_document(doc_id: str) -> dict | None:
    existing = get_document(doc_id)
    if not existing:
        return None
    with get_conn() as conn:
        conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
    return existing


def get_chunks_for_docs(doc_ids: list[str] | None = None) -> list[dict]:
    with get_conn() as conn:
        if doc_ids:
            placeholders = ",".join("?" for _ in doc_ids)
            rows = conn.execute(
                f"""
                SELECT dc.doc_id, dc.chunk_index, dc.content, d.filename
                FROM document_chunks dc
                JOIN documents d ON d.id = dc.doc_id
                WHERE dc.doc_id IN ({placeholders})
                ORDER BY dc.doc_id, dc.chunk_index
                """,
                doc_ids,
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT dc.doc_id, dc.chunk_index, dc.content, d.filename
                FROM document_chunks dc
                JOIN documents d ON d.id = dc.doc_id
                ORDER BY d.created_at DESC, dc.chunk_index ASC
                """
            ).fetchall()
    return [dict(r) for r in rows]
