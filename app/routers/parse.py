from fastapi import APIRouter, Depends, Query

from app.database import db_session
from app.models import ParseUrlRequest
from app.security import get_current_user
from app.services.shikimori import search_shikimori
from app.services.url_parser import parse_chapter_url

router = APIRouter(tags=["parse"])


def _cover_url(cover_path: str) -> str:
    if not cover_path:
        return ""
    if cover_path.startswith(("http://", "https://", "/")):
        return cover_path
    return f"/covers/{cover_path}"


@router.get("/api/shikimori/search")
async def api_search_shikimori(
    q: str = Query(..., min_length=1, max_length=150),
    limit: int = Query(8, ge=1, le=15),
    user: dict = Depends(get_current_user),
) -> dict:
    results = await search_shikimori(q, limit=limit)
    return {"results": results}


@router.post("/api/parse-url")
async def api_parse_url(
    body: ParseUrlRequest,
    user: dict = Depends(get_current_user),
) -> dict:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT id, title, alt_titles, media_type, cover_path, status,
                   current_volume, current_chapter, last_url, last_source
            FROM manga
            WHERE user_id = ?
            ORDER BY COALESCE(last_read_at, updated_at) DESC
            """,
            (user["id"],),
        ).fetchall()

    user_manga = []
    for r in rows:
        item = dict(r)
        item["cover_url"] = _cover_url(item.pop("cover_path", ""))
        user_manga.append(item)

    parsed = await parse_chapter_url(
        url=body.url,
        shared_title=body.shared_title,
        shared_text=body.shared_text,
        user_manga=user_manga,
    )

    # If no existing manga matched and we have a guessed title, fetch Shikimori suggestions immediately
    shikimori_suggestions = []
    if not parsed["matched_manga"] and parsed["guessed_title"]:
        shikimori_suggestions = await search_shikimori(parsed["guessed_title"], limit=5)

    parsed["shikimori_suggestions"] = shikimori_suggestions
    return parsed
