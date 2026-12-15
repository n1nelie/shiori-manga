import sqlite3
from contextlib import contextmanager
from typing import Iterator

from app.config import settings


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    recovery_hash TEXT NOT NULL DEFAULT '',
    recovery_key_enc TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
    share_token TEXT UNIQUE,
    share_mode TEXT NOT NULL DEFAULT 'off' CHECK (share_mode IN ('off', 'catalog', 'full')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token TEXT NOT NULL UNIQUE,
    created_by INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    created_by INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    max_uses INTEGER NOT NULL DEFAULT 1,
    used_count INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    revoked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS manga (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    alt_titles TEXT NOT NULL DEFAULT '',
    media_type TEXT NOT NULL DEFAULT 'manga' CHECK (media_type IN ('manga', 'manhwa', 'manhua', 'other')),
    shikimori_id TEXT,
    cover_path TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'reading' CHECK (status IN ('reading', 'planned', 'paused', 'completed', 'dropped')),
    rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 10)),
    current_volume REAL,
    current_chapter REAL NOT NULL DEFAULT 0,
    last_url TEXT NOT NULL DEFAULT '',
    last_source TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    last_read_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_manga_user_status ON manga(user_id, status);
CREATE INDEX IF NOT EXISTS idx_manga_user_type ON manga(user_id, media_type);
CREATE INDEX IF NOT EXISTS idx_manga_user_last_read ON manga(user_id, last_read_at DESC);

CREATE TABLE IF NOT EXISTS reading_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manga_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    volume REAL,
    chapter REAL NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    source_name TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    read_at TEXT NOT NULL,
    FOREIGN KEY (manga_id) REFERENCES manga(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_history_manga ON reading_history(manga_id, read_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_user ON reading_history(user_id, read_at DESC);
"""


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(settings.db_path), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def init_db() -> None:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.covers_dir.mkdir(parents=True, exist_ok=True)
    conn = get_connection()
    try:
        conn.executescript(SCHEMA_SQL)
        # Lightweight forward migration for existing databases
        cols = {row["name"] for row in conn.execute("PRAGMA table_info(users)").fetchall()}
        if "recovery_hash" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN recovery_hash TEXT NOT NULL DEFAULT ''")
        if "recovery_key_enc" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN recovery_key_enc TEXT NOT NULL DEFAULT ''")
        conn.commit()
    finally:
        conn.close()


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
