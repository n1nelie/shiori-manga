import re
from typing import Any, Optional
from urllib.parse import unquote, urlparse

import httpx
from bs4 import BeautifulSoup

from app.services.shikimori import is_safe_public_url

BROWSER_UA = (
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36"
)

KNOWN_SOURCE_NAMES = {
    "mangalib.me": "MangaLib",
    "ranobelib.me": "RanobeLib",
    "hentailib.me": "HentaiLib",
    "slashlib.me": "SlashLib",
    "remanga.org": "ReManga",
    "senkuro.com": "Senkuro",
    "mangabuff.ru": "MangaBuff",
    "mangapoisk.live": "MangaPoisk",
    "mangapoisk.me": "MangaPoisk",
    "readmanga.live": "ReadManga",
    "mintmanga.live": "MintManga",
    "selfmanga.live": "SelfManga",
    "mangadex.org": "MangaDex",
    "teletype.in": "Teletype",
    "telegra.ph": "Telegraph",
    "mangahub.ru": "MangaHub",
    "desu.me": "Desu.me",
    "desu.city": "Desu",
    "mangachan.me": "MangaChan",
    "com-x.life": "Com-X",
    "webtoons.com": "Webtoon",
    "newmanga.org": "NewManga",
    "mangaplus.shueisha.co.jp": "MANGA Plus",
}

TITLE_NOISE_PATTERNS = [
    r"(?i)\bчитать\s+(мангу|манхву|маньхуа|комикс|онлайн|бесплатно)\b.*",
    r"(?i)\bонлайн\s+бесплатно\b.*",
    r"(?i)\bна\s+русском\b.*",
    r"(?i)\b(том|vol\.?|volume|т\.?)\s*\d+(?:[.,]\d+)?\s*(глава|гл\.?|ch\.?|chapter)\s*\d+(?:[.,]\d+)?.*",
    r"(?i)\b(глава|гл\.?|ch\.?|chapter)\s*№?\s*\d+(?:[.,]\d+)?.*",
    r"(?i)\bтом\s*\d+(?:[.,]\d+)?\b.*",
    r"(?i)\s*[\|\-—–•·:]\s*(mangalib|remanga|senkuro|mangabuff|readmanga|mintmanga|teletype|telegraph|mangapoisk|mangahub|mangadex|desu\.me|newmanga).*$",
    r"(?i)^\s*(манга|манхва|маньхуа)\s+",
]


def _to_number(raw: str) -> Optional[float]:
    if not raw:
        return None
    try:
        val = float(raw.replace(",", "."))
        return int(val) if val.is_integer() else val
    except ValueError:
        return None


def extract_source_name(url: str) -> str:
    try:
        host = (urlparse(url).hostname or "").lower()
    except Exception:
        return ""
    if host.startswith("www."):
        host = host[4:]
    # Strip common mobile/version subdomains like m. or v2.
    parts = host.split(".")
    base = ".".join(parts[-2:]) if len(parts) >= 2 else host
    if host in KNOWN_SOURCE_NAMES:
        return KNOWN_SOURCE_NAMES[host]
    if base in KNOWN_SOURCE_NAMES:
        return KNOWN_SOURCE_NAMES[base]
    return base or host


def extract_vol_chap_from_text(text: str) -> tuple[Optional[float], Optional[float]]:
    if not text:
        return None, None

    # 1. Combined Volume + Chapter (Russian & English)
    combined_patterns = [
        r"(?i)(?:том|vol\.?|volume|т\.?)\s*[:№#\-]?\s*(\d+(?:[.,]\d+)?)\s*[,/\-\s]+\s*(?:глава|гл\.?|chapter|ch\.?)\s*[:№#\-]?\s*(\d+(?:[.,]\d+)?)",
        r"(?i)\bv(\d+(?:\.\d+)?)\s*[/\-_\s]+c(?:h)?(\d+(?:\.\d+)?)\b",
    ]
    for pat in combined_patterns:
        m = re.search(pat, text)
        if m:
            return _to_number(m.group(1)), _to_number(m.group(2))

    # 2. Separate chapter and optional volume
    vol = None
    vol_match = re.search(r"(?i)(?:том|vol\.?|volume)\s*[:№#\-]?\s*(\d+(?:[.,]\d+)?)", text)
    if vol_match:
        vol = _to_number(vol_match.group(1))

    chap = None
    chap_patterns = [
        r"(?i)(?:глава|гл\.?|chapter|ch\.?|glava)\s*[:№#\-_]?\s*(\d+(?:[.,]\d+)?)",
        r"(?i)(\d+(?:[.,]\d+)?)\s*(?:глава|гл\.?|chapter)\b",
        r"(?i)(?:эпизод|episode|ep\.?)\s*[:№#\-]?\s*(\d+(?:[.,]\d+)?)",
        r"(?<!\d)#(\d+(?:[.,]\d+)?)\b",
    ]
    for pat in chap_patterns:
        m = re.search(pat, text)
        if m:
            chap = _to_number(m.group(1))
            break

    return vol, chap


def extract_from_url_structure(url: str) -> dict[str, Any]:
    """Parses URL path patterns for popular Russian & international manga readers."""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    path = unquote(parsed.path or "")
    segments = [s for s in path.split("/") if s]

    vol: Optional[float] = None
    chap: Optional[float] = None
    slug_guess = ""

    # MangaLib / RanobeLib: /ru/1234--solo-leveling/read/v1/c45 or /solo-leveling/v1/c45
    if "lib.me" in host or "mangalib" in host:
        m = re.search(r"/v(\d+(?:\.\d+)?)/c(\d+(?:\.\d+)?)", path, re.IGNORECASE)
        if m:
            vol = _to_number(m.group(1))
            chap = _to_number(m.group(2))
        for seg in segments:
            if seg in ("ru", "en", "manga", "read") or re.match(r"^[vc]\d", seg, re.I):
                continue
            cleaned = re.sub(r"^\d+--", "", seg)
            if cleaned and not cleaned.isdigit():
                slug_guess = cleaned
                break

    # MangaBuff: /manga/<slug>/<vol>/<chap>
    elif "mangabuff" in host:
        if len(segments) >= 4 and segments[0] == "manga":
            slug_guess = segments[1]
            vol = _to_number(segments[2])
            chap = _to_number(segments[3])
        elif len(segments) >= 2 and segments[0] == "manga":
            slug_guess = segments[1]

    # ReadManga / MintManga / SelfManga: /<slug>/vol2/15
    elif any(k in host for k in ("readmanga", "mintmanga", "selfmanga")):
        if segments:
            slug_guess = segments[0]
        m = re.search(r"/vol(\d+)/(\d+(?:\.\d+)?)", path, re.IGNORECASE)
        if m:
            vol = _to_number(m.group(1))
            chap = _to_number(m.group(2))

    # ReManga / Senkuro / MangaPoisk / MangaHub / generic /manga/<slug>/...
    else:
        for i, seg in enumerate(segments):
            if seg.lower() in ("manga", "manhwa", "manhua", "title", "titles", "comics", "comic"):
                if i + 1 < len(segments):
                    cand = segments[i + 1]
                    if not cand.isdigit() and cand.lower() not in ("read", "chapter", "chapters"):
                        slug_guess = re.sub(r"^\d+[-_]+", "", cand)
                        break

        # Generic URL chapter patterns
        v_url, c_url = extract_vol_chap_from_text(path.replace("-", " ").replace("_", " ").replace("/", " "))
        if vol is None:
            vol = v_url
        if chap is None:
            chap = c_url

        if chap is None:
            m = re.search(r"/(?:chapter|ch|glava|read)[/\-_]?(\d+(?:\.\d+)?)", path, re.IGNORECASE)
            if m:
                chap = _to_number(m.group(1))

    # Teletype slug cleanup: /@author/solo-leveling-glava-42
    if "teletype.in" in host and len(segments) >= 2:
        article_slug = segments[-1]
        v_tt, c_tt = extract_vol_chap_from_text(article_slug.replace("-", " ").replace("_", " "))
        if vol is None:
            vol = v_tt
        if chap is None:
            chap = c_tt
        if not slug_guess:
            slug_guess = article_slug

    # Humanize slug guess
    title_from_slug = ""
    if slug_guess:
        t = re.sub(r"[-_]+", " ", slug_guess)
        t = re.sub(r"(?i)\b(glava|chapter|ch|vol|tom)\s*\d+.*$", "", t).strip()
        # Ignore random hash-like slugs
        if len(t) >= 2 and not re.fullmatch(r"[0-9a-f]{8,}", t.replace(" ", ""), re.I):
            title_from_slug = t

    return {
        "volume": vol,
        "chapter": chap,
        "slug_title": title_from_slug,
    }


GARBAGE_PAGE_TITLES = {
    "just a moment",
    "attention required",
    "access denied",
    "403 forbidden",
    "404 not found",
    "502 bad gateway",
    "503 service unavailable",
    "cloudflare",
    "авторизация",
    "вход",
    "login",
    "sign in",
}


def clean_manga_title(raw: str) -> str:
    if not raw:
        return ""
    text = raw.strip()
    # Replace multiple whitespace
    text = re.sub(r"\s+", " ", text)
    for pat in TITLE_NOISE_PATTERNS:
        text = re.sub(pat, "", text).strip()
    # Trim trailing separators
    text = re.sub(r"[\s\-—–\|:•·,/]+$", "", text).strip()
    text = re.sub(r"^[\s\-—–\|:•·,/]+", "", text).strip()
    if text.lower().rstrip(".!") in GARBAGE_PAGE_TITLES:
        return ""
    return text


async def fetch_page_metadata(url: str) -> dict[str, str]:
    if not is_safe_public_url(url):
        return {}
    headers = {
        "User-Agent": BROWSER_UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
    }
    try:
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers=headers) as client:
            async with client.stream("GET", url) as resp:
                if resp.status_code >= 400:
                    return {}
                ctype = resp.headers.get("content-type", "").lower()
                if "html" not in ctype and "xml" not in ctype:
                    return {}
                chunks: list[bytes] = []
                total = 0
                async for chunk in resp.aiter_bytes(16384):
                    chunks.append(chunk)
                    total += len(chunk)
                    if total >= 256 * 1024:
                        break
                raw_html = b"".join(chunks)
        soup = BeautifulSoup(raw_html, "html.parser")
        og_title = ""
        og_image = ""
        og_site = ""
        title_tag = soup.title.string.strip() if soup.title and soup.title.string else ""

        for meta in soup.find_all("meta"):
            prop = (meta.get("property") or meta.get("name") or "").lower()
            content = (meta.get("content") or "").strip()
            if not content:
                continue
            if prop in ("og:title", "twitter:title") and not og_title:
                og_title = content
            elif prop in ("og:image", "twitter:image") and not og_image:
                og_image = content
            elif prop == "og:site_name" and not og_site:
                og_site = content

        return {
            "page_title": title_tag,
            "og_title": og_title,
            "og_image": og_image,
            "og_site": og_site,
        }
    except Exception:
        return {}


MATCH_STOP_WORDS = {
    # Japanese romaji particles
    "wa", "no", "ga", "ni", "wo", "de", "to", "mo", "ya", "ka", "na", "kara", "made",
    # English common words
    "the", "and", "for", "with", "from", "that", "this", "into", "not", "are", "you",
    "your", "about", "just", "only", "new", "all",
    # Russian common words
    "что", "как", "для", "или", "при", "без", "под", "над", "про", "это", "мне",
    "мой", "моя", "мои", "твой", "тебе", "тобой", "быть", "просто", "очень", "все",
    # Manga site boilerplate
    "manga", "manhwa", "manhua", "read", "online", "chapter", "chapters", "volume",
    "vol", "book", "title", "titles", "comics", "comic", "hentai", "doujin", "reader",
    "page", "pages", "view", "catalog", "section", "mangalib", "hentailib", "ranobelib",
    "slashlib", "remanga", "senkuro", "mangabuff", "readmanga", "mintmanga", "teletype",
    "telegraph", "mangadex", "читать", "мангу", "манга", "манхва", "маньхуа", "онлайн",
    "бесплатно", "глава", "главы", "том", "тома", "русском", "перевод",
}


def _normalize_tokens(text: str) -> set[str]:
    if not text:
        return set()
    cleaned = re.sub(r"[^\wа-яёА-ЯЁ]+", " ", text.lower())
    return {
        tok
        for tok in cleaned.split()
        if len(tok) >= 3 and not tok.isdigit() and tok not in MATCH_STOP_WORDS
    }


def _extract_canonical_slug(url: str) -> str:
    info = extract_from_url_structure(url)
    return re.sub(r"\s+", " ", (info.get("slug_title") or "").lower()).strip()


def match_existing_manga(
    user_manga: list[dict[str, Any]],
    url: str,
    guessed_title: str,
    raw_titles: list[str],
) -> list[dict[str, Any]]:
    """Returns up to 3 high-confidence candidate manga from the user's catalog."""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]

    new_slug = _extract_canonical_slug(url)
    url_slug_tokens = _normalize_tokens(new_slug)

    gt = clean_manga_title(guessed_title).lower().strip()
    query_tokens = _normalize_tokens(gt)
    for rt in raw_titles:
        cleaned_rt = clean_manga_title(rt)
        if cleaned_rt:
            query_tokens |= _normalize_tokens(cleaned_rt)

    scored: list[tuple[float, dict[str, Any]]] = []
    for m in user_manga:
        score = 0.0
        title_lower = (m.get("title") or "").lower().strip()
        alt_lower = (m.get("alt_titles") or "").lower().strip()
        title_tokens = _normalize_tokens(title_lower)
        alt_tokens = _normalize_tokens(alt_lower)
        m_tokens = title_tokens | alt_tokens

        # 1. Strict URL slug comparison on the same site
        last_url = (m.get("last_url") or "").strip()
        same_host_slug_conflict = False
        if last_url:
            lp = urlparse(last_url)
            l_host = (lp.hostname or "").lower()
            if l_host.startswith("www."):
                l_host = l_host[4:]
            if l_host == host:
                old_slug = _extract_canonical_slug(last_url)
                if new_slug and old_slug:
                    if new_slug == old_slug:
                        score += 10.0
                    else:
                        same_host_slug_conflict = True

        if same_host_slug_conflict:
            # Two different title slugs on the exact same site -> definitely different manga
            continue

        # 2. Exact or high-ratio substring match with cleaned guessed title
        if gt and len(gt) >= 4:
            for ref in (title_lower, alt_lower):
                if not ref:
                    continue
                if gt == ref:
                    score += 10.0
                    break
                if gt in ref or ref in gt:
                    ratio = min(len(gt), len(ref)) / max(len(gt), len(ref))
                    if ratio >= 0.65:
                        score += 6.5
                        break

        # 3. True Jaccard token similarity against title and alt_titles separately
        for candidate_tokens in (query_tokens, url_slug_tokens):
            if not candidate_tokens:
                continue
            for ref_tokens in (title_tokens, alt_tokens, m_tokens):
                if not ref_tokens:
                    continue
                overlap = len(candidate_tokens & ref_tokens)
                if overlap == 0:
                    continue
                # Require at least 2 shared meaningful words, OR 1 exact single-word title (>=4 chars)
                if overlap == 1:
                    if len(candidate_tokens) == 1 and len(ref_tokens) == 1:
                        only_tok = next(iter(candidate_tokens))
                        if len(only_tok) >= 4:
                            score = max(score, 8.0)
                    continue
                jaccard = overlap / len(candidate_tokens | ref_tokens)
                if jaccard >= 0.5:
                    score = max(score, 5.0 + jaccard * 5.0)

        if score >= 6.0:
            scored.append((score, m))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [pair[1] for pair in scored[:3]]


async def parse_chapter_url(
    url: str,
    shared_title: str = "",
    shared_text: str = "",
    user_manga: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    raw_url = url.strip()
    if raw_url and not raw_url.startswith(("http://", "https://")):
        # Sometimes Android share puts "Title https://..." inside text
        m_url = re.search(r"https?://\S+", raw_url)
        if m_url:
            raw_url = m_url.group(0)
        else:
            raw_url = f"https://{raw_url}"

    source_name = extract_source_name(raw_url)
    url_info = extract_from_url_structure(raw_url)
    meta = await fetch_page_metadata(raw_url)

    # Combine all text signals for volume/chapter & title detection
    vol = url_info["volume"]
    chap = url_info["chapter"]

    candidate_texts = [
        meta.get("og_title", ""),
        meta.get("page_title", ""),
        shared_title.strip(),
        shared_text.strip(),
    ]

    for txt in candidate_texts:
        if not txt:
            continue
        v2, c2 = extract_vol_chap_from_text(txt)
        if vol is None and v2 is not None:
            vol = v2
        if chap is None and c2 is not None:
            chap = c2

    # Choose best title guess
    guessed_title = ""
    for candidate in (
        meta.get("og_title", ""),
        meta.get("page_title", ""),
        shared_title.strip(),
        url_info.get("slug_title", ""),
    ):
        cleaned = clean_manga_title(candidate)
        if cleaned and len(cleaned) >= 2:
            guessed_title = cleaned
            break

    matches = match_existing_manga(
        user_manga or [],
        raw_url,
        guessed_title,
        [t for t in candidate_texts if t],
    )

    return {
        "url": raw_url,
        "source_name": source_name or meta.get("og_site", ""),
        "guessed_title": guessed_title,
        "raw_page_title": meta.get("og_title") or meta.get("page_title") or shared_title.strip(),
        "og_image": meta.get("og_image", ""),
        "volume": vol,
        "chapter": chap,
        "matched_manga": matches[0] if matches else None,
        "possible_matches": matches,
    }
