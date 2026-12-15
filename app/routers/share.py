import secrets

from fastapi import APIRouter, Depends, HTTPException, status

from app.database import db_session
from app.models import ShareSettingsRequest
from app.security import get_current_user

router = APIRouter(tags=["share"])


def _cover_public_url(cover_path: str) -> str:
    if not cover_path:
        return ""
    if cover_path.startswith("http://") or cover_path.startswith("https://") or cover_path.startswith("/"):
        return cover_path
    return f"/covers/{cover_path}"


@router.get("/api/share/settings")
def get_share_settings(user: dict = Depends(get_current_user)) -> dict:
    return {
        "share_mode": user["share_mode"],
        "share_token": user["share_token"],
    }


@router.put("/api/share/settings")
def update_share_settings(body: ShareSettingsRequest, user: dict = Depends(get_current_user)) -> dict:
    token = user["share_token"]
    if body.share_mode != "off" and not token:
        token = secrets.token_urlsafe(16)

    with db_session() as conn:
        conn.execute(
            "UPDATE users SET share_mode = ?, share_token = ? WHERE id = ?",
            (body.share_mode, token, user["id"]),
        )
    return {
        "share_mode": body.share_mode,
        "share_token": token,
    }


@router.post("/api/share/regenerate")
def regenerate_share_token(user: dict = Depends(get_current_user)) -> dict:
    new_token = secrets.token_urlsafe(16)
    with db_session() as conn:
        conn.execute(
            "UPDATE users SET share_token = ? WHERE id = ?",
            (new_token, user["id"]),
        )
    return {
        "share_mode": user["share_mode"],
        "share_token": new_token,
    }


@router.get("/api/public/share/{token}")
def get_public_shared_catalog(token: str) -> dict:
    with db_session() as conn:
        owner = conn.execute(
            "SELECT id, display_name, share_mode FROM users WHERE share_token = ?",
            (token,),
        ).fetchone()
        if not owner or owner["share_mode"] == "off":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Ссылка недействительна или доступ к каталогу закрыт",
            )

        mode = owner["share_mode"]
        manga_rows = conn.execute(
            """
            SELECT id, title, alt_titles, media_type, shikimori_id, cover_path,
                   status, rating, current_volume, current_chapter,
                   last_url, last_source, notes, last_read_at, updated_at
            FROM manga
            WHERE user_id = ?
            ORDER BY COALESCE(last_read_at, updated_at) DESC
            """,
            (owner["id"],),
        ).fetchall()

        items = []
        for row in manga_rows:
            item = {
                "id": row["id"],
                "title": row["title"],
                "alt_titles": row["alt_titles"],
                "media_type": row["media_type"],
                "cover_url": _cover_public_url(row["cover_path"]),
                "status": row["status"],
                "rating": row["rating"],
                "current_volume": row["current_volume"],
                "current_chapter": row["current_chapter"],
                "notes": row["notes"],
            }
            if mode == "full":
                item["last_url"] = row["last_url"]
                item["last_source"] = row["last_source"]
                item["last_read_at"] = row["last_read_at"]
            items.append(item)

        recent_history = []
        if mode == "full":
            hist_rows = conn.execute(
                """
                SELECT h.id, h.manga_id, m.title AS manga_title, m.media_type, m.cover_path,
                       h.volume, h.chapter, h.url, h.source_name, h.note, h.read_at
                FROM reading_history h
                JOIN manga m ON m.id = h.manga_id
                WHERE h.user_id = ?
                ORDER BY h.read_at DESC
                LIMIT 60
                """,
                (owner["id"],),
            ).fetchall()
            for r in hist_rows:
                recent_history.append(
                    {
                        "id": r["id"],
                        "manga_id": r["manga_id"],
                        "manga_title": r["manga_title"],
                        "media_type": r["media_type"],
                        "cover_url": _cover_public_url(r["cover_path"]),
                        "volume": r["volume"],
                        "chapter": r["chapter"],
                        "url": r["url"],
                        "source_name": r["source_name"],
                        "note": r["note"],
                        "read_at": r["read_at"],
                    }
                )

    return {
        "owner_name": owner["display_name"],
        "share_mode": mode,
        "manga": items,
        "history": recent_history,
    }
