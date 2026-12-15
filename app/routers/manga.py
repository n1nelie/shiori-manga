import hashlib
import math
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status

from app.config import settings
from app.database import db_session
from app.models import (
    ChapterLogRequest,
    HistoryUpdateRequest,
    MangaCreateRequest,
    MangaUpdateRequest,
)
from app.security import get_current_user, utc_now_iso
from app.services.shikimori import CONTENT_TYPE_EXT, download_and_cache_cover
from app.services.url_parser import extract_source_name

router = APIRouter(tags=["manga"])


def _public_cover_url(cover_path: str) -> str:
    if not cover_path:
        return ""
    if cover_path.startswith(("http://", "https://", "/")):
        return cover_path
    return f"/covers/{cover_path}"


def _serialize_manga(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["cover_url"] = _public_cover_url(d.pop("cover_path", ""))
    return d


def _recalculate_manga_from_history(conn: Any, manga_id: int, user_id: int) -> None:
    latest = conn.execute(
        """
        SELECT volume, chapter, url, source_name, read_at
        FROM reading_history
        WHERE manga_id = ? AND user_id = ?
        ORDER BY read_at DESC, id DESC
        LIMIT 1
        """,
        (manga_id, user_id),
    ).fetchone()
    now = utc_now_iso()
    if latest:
        conn.execute(
            """
            UPDATE manga
            SET current_volume = ?, current_chapter = ?, last_url = ?, last_source = ?,
                last_read_at = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                latest["volume"],
                latest["chapter"],
                latest["url"],
                latest["source_name"],
                latest["read_at"],
                now,
                manga_id,
                user_id,
            ),
        )
    else:
        conn.execute(
            """
            UPDATE manga
            SET current_volume = NULL, current_chapter = 0, last_url = '', last_source = '',
                last_read_at = NULL, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (now, manga_id, user_id),
        )


@router.get("/api/manga")
def list_manga(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    media_type: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    sort: str = Query(default="last_read"),
    user: dict = Depends(get_current_user),
) -> dict:
    clauses = ["user_id = ?"]
    params: list[Any] = [user["id"]]

    if status_filter and status_filter != "all":
        clauses.append("status = ?")
        params.append(status_filter)

    if media_type and media_type != "all":
        clauses.append("media_type = ?")
        params.append(media_type)

    if q and q.strip():
        like = f"%{q.strip()}%"
        clauses.append("(title LIKE ? OR alt_titles LIKE ? OR notes LIKE ? OR last_source LIKE ?)")
        params.extend([like, like, like, like])

    order_map = {
        "last_read": "COALESCE(last_read_at, updated_at) DESC, id DESC",
        "updated": "updated_at DESC, id DESC",
        "title": "title COLLATE NOCASE ASC",
        "rating": "COALESCE(rating, 0) DESC, COALESCE(last_read_at, updated_at) DESC",
        "created": "created_at DESC, id DESC",
    }
    order_by = order_map.get(sort, order_map["last_read"])

    where_sql = " AND ".join(clauses)
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM manga WHERE {where_sql} ORDER BY {order_by}",
            params,
        ).fetchall()

        counts_rows = conn.execute(
            "SELECT status, media_type, COUNT(*) AS cnt FROM manga WHERE user_id = ? GROUP BY status, media_type",
            (user["id"],),
        ).fetchall()

    status_counts: dict[str, int] = {"all": 0, "reading": 0, "planned": 0, "paused": 0, "completed": 0, "dropped": 0}
    type_counts: dict[str, int] = {"all": 0, "manga": 0, "manhwa": 0, "manhua": 0, "other": 0}
    for r in counts_rows:
        c = r["cnt"]
        status_counts["all"] += c
        status_counts[r["status"]] = status_counts.get(r["status"], 0) + c
        type_counts["all"] += c
        type_counts[r["media_type"]] = type_counts.get(r["media_type"], 0) + c

    return {
        "items": [_serialize_manga(r) for r in rows],
        "counts": {
            "status": status_counts,
            "media_type": type_counts,
        },
    }


@router.post("/api/manga", status_code=status.HTTP_201_CREATED)
async def create_manga(
    body: MangaCreateRequest,
    user: dict = Depends(get_current_user),
) -> dict:
    now = utc_now_iso()
    cover_path = ""
    if body.cover_url.strip():
        cached = await download_and_cache_cover(body.cover_url.strip())
        cover_path = cached or body.cover_url.strip()

    source_name = body.last_source.strip() or (extract_source_name(body.last_url) if body.last_url else "")
    has_initial_progress = body.current_chapter > 0 or bool(body.last_url.strip())
    last_read_at = now if has_initial_progress else None

    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO manga (
                user_id, title, alt_titles, media_type, shikimori_id, cover_path,
                status, rating, current_volume, current_chapter,
                last_url, last_source, notes, last_read_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user["id"],
                body.title.strip(),
                body.alt_titles.strip(),
                body.media_type,
                body.shikimori_id,
                cover_path,
                body.status,
                body.rating,
                body.current_volume,
                body.current_chapter,
                body.last_url.strip(),
                source_name,
                body.notes.strip(),
                last_read_at,
                now,
                now,
            ),
        )
        manga_id = cur.lastrowid

        if body.log_initial_history and has_initial_progress:
            conn.execute(
                """
                INSERT INTO reading_history (manga_id, user_id, volume, chapter, url, source_name, note, read_at)
                VALUES (?, ?, ?, ?, ?, ?, '', ?)
                """,
                (
                    manga_id,
                    user["id"],
                    body.current_volume,
                    body.current_chapter,
                    body.last_url.strip(),
                    source_name,
                    now,
                ),
            )

        row = conn.execute("SELECT * FROM manga WHERE id = ?", (manga_id,)).fetchone()

    return {"manga": _serialize_manga(row)}


@router.get("/api/manga/{manga_id}")
def get_manga_detail(manga_id: int, user: dict = Depends(get_current_user)) -> dict:
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM manga WHERE id = ? AND user_id = ?",
            (manga_id, user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Тайтл не найден")

        history_rows = conn.execute(
            """
            SELECT id, manga_id, volume, chapter, url, source_name, note, read_at
            FROM reading_history
            WHERE manga_id = ? AND user_id = ?
            ORDER BY read_at DESC, id DESC
            LIMIT 200
            """,
            (manga_id, user["id"]),
        ).fetchall()

    return {
        "manga": _serialize_manga(row),
        "history": [dict(h) for h in history_rows],
    }


@router.patch("/api/manga/{manga_id}")
async def update_manga(
    manga_id: int,
    body: MangaUpdateRequest,
    user: dict = Depends(get_current_user),
) -> dict:
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM manga WHERE id = ? AND user_id = ?",
            (manga_id, user["id"]),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Тайтл не найден")

    updates: dict[str, Any] = {}
    if body.title is not None:
        updates["title"] = body.title.strip()
    if body.alt_titles is not None:
        updates["alt_titles"] = body.alt_titles.strip()
    if body.media_type is not None:
        updates["media_type"] = body.media_type
    if body.shikimori_id is not None:
        updates["shikimori_id"] = body.shikimori_id or None
    if body.status is not None:
        updates["status"] = body.status
    if body.rating is not None:
        updates["rating"] = None if body.rating == 0 else body.rating
    if body.current_volume is not None:
        updates["current_volume"] = None if body.current_volume < 0 else body.current_volume
    if body.current_chapter is not None:
        updates["current_chapter"] = body.current_chapter
    if body.last_url is not None:
        updates["last_url"] = body.last_url.strip()
        if body.last_source is None and body.last_url.strip():
            updates["last_source"] = extract_source_name(body.last_url.strip())
    if body.last_source is not None:
        updates["last_source"] = body.last_source.strip()
    if body.notes is not None:
        updates["notes"] = body.notes.strip()
    if body.cover_url is not None:
        raw_cover = body.cover_url.strip()
        if not raw_cover:
            updates["cover_path"] = ""
        else:
            cached = await download_and_cache_cover(raw_cover)
            updates["cover_path"] = cached or raw_cover

    updates["updated_at"] = utc_now_iso()

    set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
    values = list(updates.values()) + [manga_id, user["id"]]

    with db_session() as conn:
        conn.execute(f"UPDATE manga SET {set_clause} WHERE id = ? AND user_id = ?", values)
        row = conn.execute("SELECT * FROM manga WHERE id = ?", (manga_id,)).fetchone()

    return {"manga": _serialize_manga(row)}


@router.delete("/api/manga/{manga_id}")
def delete_manga(manga_id: int, user: dict = Depends(get_current_user)) -> dict:
    with db_session() as conn:
        res = conn.execute(
            "DELETE FROM manga WHERE id = ? AND user_id = ?",
            (manga_id, user["id"]),
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Тайтл не найден")
    return {"ok": True}


@router.post("/api/manga/{manga_id}/cover")
async def upload_manga_cover(
    manga_id: int,
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
) -> dict:
    ctype = (file.content_type or "").lower()
    ext = CONTENT_TYPE_EXT.get(ctype)
    if not ext:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Поддерживаются только изображения JPG, PNG, WebP или GIF",
        )
    content = await file.read(settings.max_cover_bytes + 1)
    if len(content) > settings.max_cover_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Файл слишком большой (максимум 5 МБ)",
        )
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Пустой файл")

    digest = hashlib.sha256(content).hexdigest()[:24]
    filename = f"{digest}{ext}"
    target = settings.covers_dir / filename
    if not target.exists():
        target.write_bytes(content)

    now = utc_now_iso()
    with db_session() as conn:
        res = conn.execute(
            "UPDATE manga SET cover_path = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (filename, now, manga_id, user["id"]),
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Тайтл не найден")
        row = conn.execute("SELECT * FROM manga WHERE id = ?", (manga_id,)).fetchone()

    return {"manga": _serialize_manga(row)}


@router.post("/api/manga/{manga_id}/chapters", status_code=status.HTTP_201_CREATED)
async def log_chapter(
    manga_id: int,
    body: ChapterLogRequest,
    user: dict = Depends(get_current_user),
) -> dict:
    now = utc_now_iso()
    read_at = (body.read_at or "").strip() or now

    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM manga WHERE id = ? AND user_id = ?",
            (manga_id, user["id"]),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Тайтл не найден")

    # Optionally download & cache cover if provided and either manga has no cover yet or replace_cover=True
    new_cover_path = existing["cover_path"]
    if body.cover_url and body.cover_url.strip():
        if body.replace_cover or not existing["cover_path"]:
            cached = await download_and_cache_cover(body.cover_url.strip())
            new_cover_path = cached or body.cover_url.strip()

    new_shikimori_id = existing["shikimori_id"] or (body.shikimori_id or None)
    new_alt_titles = existing["alt_titles"] or (body.alt_titles or "").strip()
    new_media_type = body.media_type if (body.media_type and body.replace_cover) else existing["media_type"]

    with db_session() as conn:
        url = body.url.strip()
        source_name = body.source_name.strip() or (extract_source_name(url) if url else existing["last_source"])
        volume = body.volume if body.volume is not None else existing["current_volume"]

        cur = conn.execute(
            """
            INSERT INTO reading_history (manga_id, user_id, volume, chapter, url, source_name, note, read_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (manga_id, user["id"], volume, body.chapter, url, source_name, body.note.strip(), read_at),
        )
        history_id = cur.lastrowid

        new_status = existing["status"]
        if body.update_status_if_planned and existing["status"] == "planned":
            new_status = "reading"

        new_url = url or existing["last_url"]
        new_source = source_name or existing["last_source"]

        conn.execute(
            """
            UPDATE manga
            SET current_volume = ?, current_chapter = ?, last_url = ?, last_source = ?,
                status = ?, cover_path = ?, shikimori_id = ?, alt_titles = ?, media_type = ?,
                last_read_at = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                volume,
                body.chapter,
                new_url,
                new_source,
                new_status,
                new_cover_path,
                new_shikimori_id,
                new_alt_titles,
                new_media_type,
                read_at,
                now,
                manga_id,
                user["id"],
            ),
        )

        manga_row = conn.execute("SELECT * FROM manga WHERE id = ?", (manga_id,)).fetchone()
        hist_row = conn.execute("SELECT * FROM reading_history WHERE id = ?", (history_id,)).fetchone()

    return {
        "manga": _serialize_manga(manga_row),
        "entry": dict(hist_row),
    }


@router.post("/api/manga/{manga_id}/increment")
def increment_chapter(manga_id: int, user: dict = Depends(get_current_user)) -> dict:
    now = utc_now_iso()
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM manga WHERE id = ? AND user_id = ?",
            (manga_id, user["id"]),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Тайтл не найден")

        next_chap = float(math.floor(existing["current_chapter"] or 0) + 1)
        new_status = "reading" if existing["status"] == "planned" else existing["status"]

        cur = conn.execute(
            """
            INSERT INTO reading_history (manga_id, user_id, volume, chapter, url, source_name, note, read_at)
            VALUES (?, ?, ?, ?, ?, ?, '', ?)
            """,
            (
                manga_id,
                user["id"],
                existing["current_volume"],
                next_chap,
                existing["last_url"],
                existing["last_source"],
                now,
            ),
        )
        conn.execute(
            """
            UPDATE manga
            SET current_chapter = ?, status = ?, last_read_at = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (next_chap, new_status, now, now, manga_id, user["id"]),
        )
        manga_row = conn.execute("SELECT * FROM manga WHERE id = ?", (manga_id,)).fetchone()
        hist_row = conn.execute("SELECT * FROM reading_history WHERE id = ?", (cur.lastrowid,)).fetchone()

    return {
        "manga": _serialize_manga(manga_row),
        "entry": dict(hist_row),
    }


@router.patch("/api/history/{history_id}")
def update_history_entry(
    history_id: int,
    body: HistoryUpdateRequest,
    user: dict = Depends(get_current_user),
) -> dict:
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM reading_history WHERE id = ? AND user_id = ?",
            (history_id, user["id"]),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Запись истории не найдена")

        updates: dict[str, Any] = {}
        if body.volume is not None:
            updates["volume"] = None if body.volume < 0 else body.volume
        if body.chapter is not None:
            updates["chapter"] = body.chapter
        if body.url is not None:
            updates["url"] = body.url.strip()
            if body.source_name is None and body.url.strip():
                updates["source_name"] = extract_source_name(body.url.strip())
        if body.source_name is not None:
            updates["source_name"] = body.source_name.strip()
        if body.note is not None:
            updates["note"] = body.note.strip()
        if body.read_at is not None and body.read_at.strip():
            updates["read_at"] = body.read_at.strip()

        if updates:
            set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
            conn.execute(
                f"UPDATE reading_history SET {set_clause} WHERE id = ? AND user_id = ?",
                list(updates.values()) + [history_id, user["id"]],
            )
            _recalculate_manga_from_history(conn, existing["manga_id"], user["id"])

        entry = conn.execute("SELECT * FROM reading_history WHERE id = ?", (history_id,)).fetchone()
        manga_row = conn.execute("SELECT * FROM manga WHERE id = ?", (existing["manga_id"],)).fetchone()

    return {
        "entry": dict(entry),
        "manga": _serialize_manga(manga_row),
    }


@router.delete("/api/history/{history_id}")
def delete_history_entry(history_id: int, user: dict = Depends(get_current_user)) -> dict:
    with db_session() as conn:
        existing = conn.execute(
            "SELECT manga_id FROM reading_history WHERE id = ? AND user_id = ?",
            (history_id, user["id"]),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Запись истории не найдена")

        conn.execute("DELETE FROM reading_history WHERE id = ? AND user_id = ?", (history_id, user["id"]))
        _recalculate_manga_from_history(conn, existing["manga_id"], user["id"])
        manga_row = conn.execute("SELECT * FROM manga WHERE id = ?", (existing["manga_id"],)).fetchone()

    return {"ok": True, "manga": _serialize_manga(manga_row)}


@router.get("/api/history")
def list_recent_history(
    limit: int = Query(100, ge=1, le=300),
    offset: int = Query(0, ge=0),
    user: dict = Depends(get_current_user),
) -> dict:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT h.id, h.manga_id, m.title AS manga_title, m.media_type, m.cover_path,
                   h.volume, h.chapter, h.url, h.source_name, h.note, h.read_at
            FROM reading_history h
            JOIN manga m ON m.id = h.manga_id
            WHERE h.user_id = ?
            ORDER BY h.read_at DESC, h.id DESC
            LIMIT ? OFFSET ?
            """,
            (user["id"], limit, offset),
        ).fetchall()

    items = []
    for r in rows:
        d = dict(r)
        d["cover_url"] = _public_cover_url(d.pop("cover_path", ""))
        items.append(d)
    return {"items": items}


@router.get("/api/backup/export")
def export_backup(user: dict = Depends(get_current_user)) -> dict:
    with db_session() as conn:
        manga_rows = conn.execute(
            "SELECT * FROM manga WHERE user_id = ? ORDER BY id ASC",
            (user["id"],),
        ).fetchall()
        history_rows = conn.execute(
            "SELECT * FROM reading_history WHERE user_id = ? ORDER BY read_at ASC, id ASC",
            (user["id"],),
        ).fetchall()

    history_by_manga: dict[int, list[dict[str, Any]]] = {}
    for h in history_rows:
        hd = dict(h)
        mid = hd.pop("manga_id")
        hd.pop("user_id", None)
        hd.pop("id", None)
        history_by_manga.setdefault(mid, []).append(hd)

    exported_manga = []
    for m in manga_rows:
        md = dict(m)
        mid = md.pop("id")
        md.pop("user_id", None)
        md["history"] = history_by_manga.get(mid, [])
        exported_manga.append(md)

    return {
        "version": 1,
        "app": settings.app_name,
        "exported_at": utc_now_iso(),
        "manga": exported_manga,
    }


@router.post("/api/backup/import")
def import_backup(payload: dict[str, Any], user: dict = Depends(get_current_user)) -> dict:
    items = payload.get("manga")
    if not isinstance(items, list):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Некорректный формат файла бэкапа")

    now = utc_now_iso()
    imported_manga = 0
    imported_history = 0

    valid_types = {"manga", "manhwa", "manhua", "other"}
    valid_statuses = {"reading", "planned", "paused", "completed", "dropped"}

    with db_session() as conn:
        for item in items:
            if not isinstance(item, dict):
                continue
            title = str(item.get("title") or "").strip()[:200]
            if not title:
                continue
            media_type = item.get("media_type") if item.get("media_type") in valid_types else "manga"
            m_status = item.get("status") if item.get("status") in valid_statuses else "reading"
            rating = item.get("rating")
            if not isinstance(rating, int) or not (1 <= rating <= 10):
                rating = None

            existing = conn.execute(
                "SELECT id FROM manga WHERE user_id = ? AND title = ? COLLATE NOCASE AND media_type = ?",
                (user["id"], title, media_type),
            ).fetchone()

            if existing:
                manga_id = existing["id"]
            else:
                cur = conn.execute(
                    """
                    INSERT INTO manga (
                        user_id, title, alt_titles, media_type, shikimori_id, cover_path,
                        status, rating, current_volume, current_chapter,
                        last_url, last_source, notes, last_read_at, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        user["id"],
                        title,
                        str(item.get("alt_titles") or "")[:400],
                        media_type,
                        str(item.get("shikimori_id")) if item.get("shikimori_id") else None,
                        str(item.get("cover_path") or "")[:1000],
                        m_status,
                        rating,
                        item.get("current_volume"),
                        float(item.get("current_chapter") or 0),
                        str(item.get("last_url") or "")[:2000],
                        str(item.get("last_source") or "")[:120],
                        str(item.get("notes") or "")[:2000],
                        item.get("last_read_at"),
                        item.get("created_at") or now,
                        item.get("updated_at") or now,
                    ),
                )
                manga_id = cur.lastrowid
                imported_manga += 1

            history_list = item.get("history") or []
            if isinstance(history_list, list):
                for h in history_list:
                    if not isinstance(h, dict):
                        continue
                    chap = h.get("chapter")
                    read_at = h.get("read_at") or now
                    if chap is None:
                        continue
                    dup = conn.execute(
                        """
                        SELECT 1 FROM reading_history
                        WHERE manga_id = ? AND user_id = ? AND chapter = ? AND read_at = ?
                        LIMIT 1
                        """,
                        (manga_id, user["id"], float(chap), str(read_at)),
                    ).fetchone()
                    if dup:
                        continue
                    conn.execute(
                        """
                        INSERT INTO reading_history (manga_id, user_id, volume, chapter, url, source_name, note, read_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            manga_id,
                            user["id"],
                            h.get("volume"),
                            float(chap),
                            str(h.get("url") or "")[:2000],
                            str(h.get("source_name") or "")[:120],
                            str(h.get("note") or "")[:500],
                            str(read_at),
                        ),
                    )
                    imported_history += 1

    return {
        "ok": True,
        "imported_manga": imported_manga,
        "imported_history": imported_history,
    }
