import hashlib
import ipaddress
import socket
from typing import Any
from urllib.parse import urlparse

import httpx

from app.config import settings

SHIKIMORI_HOSTS = ("https://shikimori.io", "https://shikimori.one", "https://shikimori.me")
USER_AGENT = "ShioriMangaTracker/1.0 (+https://github.com/local/shiori)"

CONTENT_TYPE_EXT = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


def map_shikimori_kind(kind: str) -> str:
    k = (kind or "").lower()
    if k == "manhwa":
        return "manhwa"
    if k == "manhua":
        return "manhua"
    if k in ("manga", "one_shot", "doujin"):
        return "manga"
    return "other"


def is_safe_public_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False
        hostname = parsed.hostname
        if not hostname:
            return False
        if hostname.lower() in ("localhost", "localhost.localdomain"):
            return False
        # Resolve hostname and reject private/loopback/link-local/reserved IPs
        infos = socket.getaddrinfo(hostname, None)
        for info in infos:
            ip_str = info[4][0]
            ip = ipaddress.ip_address(ip_str)
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_multicast
                or ip.is_reserved
                or ip.is_unspecified
            ):
                return False
        return True
    except Exception:
        return False


SHIKIMORI_GQL_QUERY = """
query ($search: String, $limit: Int) {
  mangas(search: $search, limit: $limit) {
    id
    name
    russian
    kind
    score
    chapters
    volumes
    status
    poster {
      originalUrl
      mainUrl
    }
  }
}
"""


def _clean_shiki_cover(raw_cover: str, host: str) -> str:
    url = (raw_cover or "").strip()
    if not url:
        return ""
    # Ignore Shikimori's "404 not found" placeholder image
    if "/assets/globals/missing_" in url or "missing_original" in url or "missing_preview" in url:
        return ""
    if url.startswith("/"):
        return f"{host}{url}"
    return url


async def search_shikimori(query: str, limit: int = 8) -> list[dict[str, Any]]:
    cleaned = query.strip()
    if not cleaned:
        return []

    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
    }
    capped = min(max(limit, 1), 15)

    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers=headers) as client:
        # 1. Prefer Shikimori GraphQL API: returns real posters even for new 2024-2026+ manga
        for host in SHIKIMORI_HOSTS:
            try:
                resp = await client.post(
                    f"{host}/api/graphql",
                    json={"query": SHIKIMORI_GQL_QUERY, "variables": {"search": cleaned, "limit": capped}},
                )
                if resp.status_code != 200:
                    continue
                payload = resp.json()
                mangas = (payload.get("data") or {}).get("mangas")
                if mangas is None:
                    continue
                results: list[dict[str, Any]] = []
                for item in mangas:
                    poster = item.get("poster") or {}
                    cover = _clean_shiki_cover(
                        poster.get("originalUrl") or poster.get("mainUrl") or "",
                        host,
                    )
                    russian = (item.get("russian") or "").strip()
                    orig = (item.get("name") or "").strip()
                    title = russian or orig
                    alt = orig if russian and orig and orig.lower() != russian.lower() else ""
                    score_val = item.get("score")
                    score_str = f"{score_val:.2f}" if isinstance(score_val, (int, float)) and score_val > 0 else ""
                    results.append(
                        {
                            "shikimori_id": str(item.get("id", "")),
                            "title": title,
                            "alt_titles": alt,
                            "media_type": map_shikimori_kind(item.get("kind", "")),
                            "kind": item.get("kind") or "manga",
                            "cover_url": cover,
                            "score": score_str,
                            "chapters": item.get("chapters") or 0,
                            "volumes": item.get("volumes") or 0,
                            "status": item.get("status") or "",
                        }
                    )
                if results:
                    return results
                break
            except Exception as exc:
                last_error = exc
                continue

        # 2. Fallback to Shikimori REST API (filtering out 404 missing placeholders)
        for host in SHIKIMORI_HOSTS:
            try:
                resp = await client.get(
                    f"{host}/api/mangas",
                    params={"search": cleaned, "limit": capped},
                )
                if resp.status_code != 200:
                    continue
                data = resp.json()
                results = []
                for item in data:
                    img = item.get("image") or {}
                    cover = _clean_shiki_cover(
                        img.get("original") or img.get("preview") or "",
                        host,
                    )
                    russian = (item.get("russian") or "").strip()
                    orig = (item.get("name") or "").strip()
                    title = russian or orig
                    alt = orig if russian and orig and orig.lower() != russian.lower() else ""
                    results.append(
                        {
                            "shikimori_id": str(item.get("id", "")),
                            "title": title,
                            "alt_titles": alt,
                            "media_type": map_shikimori_kind(item.get("kind", "")),
                            "kind": item.get("kind") or "manga",
                            "cover_url": cover,
                            "score": item.get("score") or "",
                            "chapters": item.get("chapters") or 0,
                            "volumes": item.get("volumes") or 0,
                            "status": item.get("status") or "",
                        }
                    )
                if results:
                    return results
                break
            except Exception as exc:
                last_error = exc
                continue

    if results := await _search_mangadex_fallback(cleaned, limit):
        return results

    if last_error:
        return []
    return []


async def _search_mangadex_fallback(query: str, limit: int = 8) -> list[dict[str, Any]]:
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers=headers) as client:
            resp = await client.get(
                "https://api.mangadex.org/manga",
                params={"title": query, "limit": min(max(limit, 1), 10), "includes[]": "cover_art"},
            )
            if resp.status_code != 200:
                return []
            payload = resp.json()
            out: list[dict[str, Any]] = []
            for item in payload.get("data") or []:
                attrs = item.get("attributes") or {}
                titles = attrs.get("title") or {}
                alt_list = attrs.get("altTitles") or []
                ru_title = titles.get("ru") or ""
                if not ru_title:
                    for alt in alt_list:
                        if isinstance(alt, dict) and alt.get("ru"):
                            ru_title = alt["ru"]
                            break
                primary = ru_title or titles.get("en") or next(iter(titles.values()), "")
                orig = titles.get("en") or titles.get("ja-ro") or next(iter(titles.values()), "")
                if not primary:
                    continue

                lang = (attrs.get("originalLanguage") or "").lower()
                if lang == "ko":
                    mtype = "manhwa"
                elif lang.startswith("zh"):
                    mtype = "manhua"
                elif lang == "ja":
                    mtype = "manga"
                else:
                    mtype = "other"

                cover_file = ""
                for rel in item.get("relationships") or []:
                    if rel.get("type") == "cover_art":
                        cover_file = (rel.get("attributes") or {}).get("fileName") or ""
                        break
                cover_url = (
                    f"https://uploads.mangadex.org/covers/{item['id']}/{cover_file}.512.jpg"
                    if cover_file
                    else ""
                )

                out.append(
                    {
                        "shikimori_id": "",
                        "title": primary.strip(),
                        "alt_titles": orig.strip() if orig and orig.lower() != primary.lower() else "",
                        "media_type": mtype,
                        "kind": mtype,
                        "cover_url": cover_url,
                        "score": "",
                        "chapters": 0,
                        "volumes": 0,
                        "status": attrs.get("status") or "",
                    }
                )
            return out
    except Exception:
        return []


async def download_and_cache_cover(cover_url: str) -> str:
    """Downloads an image from a public URL and caches it under DATA_DIR/covers.
    Returns the cached filename (not full path), or empty string if download fails.
    """
    url = (cover_url or "").strip()
    if not url:
        return ""
    # Already a locally cached cover path
    if url.startswith("/covers/"):
        return url.split("/covers/", 1)[1].split("?")[0]
    if not (url.startswith("http://") or url.startswith("https://")):
        return ""
    if not is_safe_public_url(url):
        return ""

    headers = {"User-Agent": USER_AGENT, "Accept": "image/*,*/*;q=0.8"}
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers=headers) as client:
            async with client.stream("GET", url) as resp:
                if resp.status_code != 200:
                    return ""
                ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
                ext = CONTENT_TYPE_EXT.get(ctype)
                if not ext:
                    # Fallback by URL extension if server sent octet-stream
                    path_lower = urlparse(url).path.lower()
                    for candidate in (".jpg", ".jpeg", ".png", ".webp", ".gif"):
                        if path_lower.endswith(candidate):
                            ext = ".jpg" if candidate == ".jpeg" else candidate
                            break
                if not ext:
                    return ""

                chunks: list[bytes] = []
                total = 0
                async for chunk in resp.aiter_bytes(16384):
                    total += len(chunk)
                    if total > settings.max_cover_bytes:
                        return ""
                    chunks.append(chunk)
                content = b"".join(chunks)
                if not content:
                    return ""

                digest = hashlib.sha256(content).hexdigest()[:24]
                filename = f"{digest}{ext}"
                target = settings.covers_dir / filename
                if not target.exists():
                    target.write_bytes(content)
                return filename
    except Exception:
        return ""
