import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Point DATA_DIR to an isolated temporary directory BEFORE importing app
_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["DATA_DIR"] = _TMP_DIR.name
os.environ["COOKIE_SECURE"] = "false"

from app.main import app  # noqa: E402
from app.services.url_parser import (  # noqa: E402
    clean_manga_title,
    extract_from_url_structure,
    extract_source_name,
    extract_vol_chap_from_text,
    match_existing_manga,
)


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_url_parser_patterns():
    assert extract_source_name("https://mangalib.me/ru/123--solo-leveling/read/v1/c45") == "MangaLib"
    assert extract_source_name("https://teletype.in/@reader/solo-leveling-glava-42") == "Teletype"
    assert extract_source_name("https://www.remanga.org/manga/berserk") == "ReManga"

    ml = extract_from_url_structure("https://mangalib.me/ru/1234--solo-leveling/read/v2/c45.5")
    assert ml["volume"] == 2
    assert ml["chapter"] == 45.5
    assert ml["slug_title"] == "solo leveling"

    tt = extract_from_url_structure("https://teletype.in/@someone/omniscient-reader-glava-120")
    assert tt["chapter"] == 120

    v, c = extract_vol_chap_from_text("Поднятие уровня в одиночку Том 3 Глава 87 — Teletype")
    assert v == 3
    assert c == 87

    assert clean_manga_title("Берсерк Том 4 Глава 12 — Читать мангу онлайн бесплатно | MangaLib") == "Берсерк"


def test_match_existing_manga():
    catalog = [
        {
            "id": 1,
            "title": "Поднятие уровня в одиночку",
            "alt_titles": "Solo Leveling",
            "last_url": "https://mangalib.me/ru/123--solo-leveling/read/v1/c40",
        },
        {
            "id": 2,
            "title": "Берсерк",
            "alt_titles": "Berserk",
            "last_url": "https://mangalib.me/ru/99--berserk/read/v1/c10",
        },
    ]
    matches = match_existing_manga(
        catalog,
        "https://teletype.in/@reader/solo-leveling-glava-45",
        "Solo Leveling",
        ["Поднятие уровня в одиночку — Глава 45"],
    )
    assert len(matches) >= 1
    assert matches[0]["id"] == 1

    # Unrelated title on same/sibling site or with common stop-words must NOT false-match
    catalog_extra = [
        {
            "id": 10,
            "title": "Хаймия пугающе мила",
            "alt_titles": "Haimiya-senpai wa Kowakute Kawaii",
            "last_url": "https://mangalib.me/ru/manga/188409--haimiya-senpai-wa-kowakute-kawaii",
        }
    ]
    assert (
        match_existing_manga(
            catalog_extra,
            "https://hentailib.me/ru/manga/99999--sophisticate",
            "sophisticate",
            ["Читать мангу Sophisticate онлайн бесплатно на HentaiLib"],
        )
        == []
    )
    assert (
        match_existing_manga(
            catalog_extra,
            "https://mangalib.me/ru/manga/77777--another-manga-wa-cool",
            "another manga wa cool",
            ["Another Manga wa Cool — Читать мангу онлайн"],
        )
        == []
    )


def test_full_auth_invite_catalog_history_and_share_flow(client: TestClient):
    # 1. Initially uninitialized and private routes reject unauthorized requests
    st = client.get("/api/auth/status").json()
    assert st["initialized"] is False
    assert st["authenticated"] is False
    assert client.get("/api/manga").status_code == 401

    # 2. Setup first admin user
    r_setup = client.post(
        "/api/auth/setup",
        json={"username": "owner", "display_name": "Владелец", "password": "secretpassword"},
    )
    assert r_setup.status_code == 201
    assert r_setup.json()["user"]["role"] == "admin"

    # Second setup must fail
    assert (
        client.post(
            "/api/auth/setup",
            json={"username": "hacker", "password": "secretpassword"},
        ).status_code
        == 400
    )

    # 3. Create manga and manhwa entries
    r_m1 = client.post(
        "/api/manga",
        json={
            "title": "Берсерк",
            "alt_titles": "Berserk",
            "media_type": "manga",
            "status": "reading",
            "rating": 10,
            "current_volume": 4,
            "current_chapter": 25,
            "last_url": "https://mangalib.me/ru/99--berserk/read/v4/c25",
        },
    )
    assert r_m1.status_code == 201
    m1 = r_m1.json()["manga"]
    assert m1["media_type"] == "manga"
    assert m1["last_source"] == "MangaLib"

    r_m2 = client.post(
        "/api/manga",
        json={
            "title": "Поднятие уровня в одиночку",
            "alt_titles": "Solo Leveling",
            "media_type": "manhwa",
            "status": "reading",
            "current_chapter": 10,
            "last_url": "https://teletype.in/@reader/solo-glava-10",
        },
    )
    assert r_m2.status_code == 201
    m2 = r_m2.json()["manga"]
    assert m2["media_type"] == "manhwa"
    assert m2["last_source"] == "Teletype"

    # 4. Filter by media_type
    only_manhwa = client.get("/api/manga?media_type=manhwa").json()
    assert len(only_manhwa["items"]) == 1
    assert only_manhwa["items"][0]["id"] == m2["id"]
    assert only_manhwa["counts"]["media_type"]["manga"] == 1
    assert only_manhwa["counts"]["media_type"]["manhwa"] == 1

    # 5. Increment chapter (+1) and log another chapter from a different source
    inc = client.post(f"/api/manga/{m2['id']}/increment").json()
    assert inc["manga"]["current_chapter"] == 11

    log2 = client.post(
        f"/api/manga/{m2['id']}/chapters",
        json={
            "chapter": 12,
            "url": "https://mangalib.me/ru/123--solo-leveling/read/v1/c12",
            "note": "Перешёл на MangaLib",
        },
    )
    assert log2.status_code == 201
    entry_id = log2.json()["entry"]["id"]
    assert log2.json()["manga"]["current_chapter"] == 12
    assert log2.json()["manga"]["last_source"] == "MangaLib"

    # Edit and then delete the latest history entry -> progress must recalculate back to 11
    upd_h = client.patch(f"/api/history/{entry_id}", json={"chapter": 12.5}).json()
    assert upd_h["manga"]["current_chapter"] == 12.5

    del_h = client.delete(f"/api/history/{entry_id}").json()
    assert del_h["ok"] is True
    assert del_h["manga"]["current_chapter"] == 11

    # 6. Private sharing: off -> 404, catalog -> no links/history, full -> includes links & history, regenerate revokes old
    share_off = client.get("/api/share/settings").json()
    assert share_off["share_mode"] == "off"

    s_cat = client.put("/api/share/settings", json={"share_mode": "catalog"}).json()
    token1 = s_cat["share_token"]
    assert token1

    pub_cat = client.get(f"/api/public/share/{token1}").json()
    assert pub_cat["share_mode"] == "catalog"
    assert len(pub_cat["manga"]) == 2
    assert "last_url" not in pub_cat["manga"][0]
    assert pub_cat["history"] == []

    client.put("/api/share/settings", json={"share_mode": "full"})
    pub_full = client.get(f"/api/public/share/{token1}").json()
    assert pub_full["share_mode"] == "full"
    assert "last_url" in pub_full["manga"][0]
    assert len(pub_full["history"]) >= 2

    regen = client.post("/api/share/regenerate").json()
    token2 = regen["share_token"]
    assert token2 != token1
    assert client.get(f"/api/public/share/{token1}").status_code == 404
    assert client.get(f"/api/public/share/{token2}").status_code == 200

    # 7. Backup export & import
    backup = client.get("/api/backup/export").json()
    assert len(backup["manga"]) == 2
    assert client.post("/api/backup/import", json=backup).json()["ok"] is True

    # 8. Invite system: create invite, logout, verify friend cannot register with bad code, then register with valid code
    inv = client.post("/api/invites", json={"note": "Для друга", "max_uses": 1, "expires_days": 7}).json()["invite"]
    client.post("/api/auth/logout")
    assert client.get("/api/manga").status_code == 401

    bad_reg = client.post(
        "/api/auth/register",
        json={"invite_code": "INVALIDCODE", "username": "friend", "password": "friendpassword"},
    )
    assert bad_reg.status_code == 400

    good_reg = client.post(
        "/api/auth/register",
        json={"invite_code": inv["code"], "username": "friend", "display_name": "Друг", "password": "friendpassword"},
    )
    assert good_reg.status_code == 201
    assert good_reg.json()["user"]["role"] == "user"

    # Friend has their own completely isolated catalog (0 items) and cannot access admin invites
    assert len(client.get("/api/manga").json()["items"]) == 0
    assert client.get("/api/invites").status_code == 403

    # Reuse of single-use invite must fail
    client.post("/api/auth/logout")
    reuse = client.post(
        "/api/auth/register",
        json={"invite_code": inv["code"], "username": "friend2", "password": "friendpassword"},
    )
    assert reuse.status_code == 400

    # 9. Robots.txt and manifest check
    assert "Disallow: /" in client.get("/robots.txt").text
    manifest = client.get("/manifest.webmanifest").json()
    assert manifest["share_target"]["action"] == "/quick-add"

    # 10. Recovery key flow: login as owner, read stored recovery key without password, regenerate, logout, recover
    assert client.post("/api/auth/login", json={"username": "owner", "password": "secretpassword"}).status_code == 200
    stored_key = client.get("/api/auth/recovery-key").json()["recovery_key"]
    assert stored_key.startswith("SHIORI-")
    r_key = client.post("/api/auth/recovery-key/regenerate").json()["recovery_key"]
    assert r_key.startswith("SHIORI-")
    assert r_key != stored_key
    assert client.get("/api/auth/recovery-key").json()["recovery_key"] == r_key

    client.post("/api/auth/logout")
    rec_resp = client.post(
        "/api/auth/recover",
        json={"username": "owner", "recovery_key": r_key, "new_password": "newpassword99"},
    )
    assert rec_resp.status_code == 200
    assert rec_resp.json()["recovery_key"] != r_key

    # Old recovery key must no longer work
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/recover",
            json={"username": "owner", "recovery_key": r_key, "new_password": "anotherpassword"},
        ).status_code
        == 400
    )

    # Login with new password succeeds
    assert client.post("/api/auth/login", json={"username": "owner", "password": "newpassword99"}).status_code == 200

    # 11. Admin password reset link for friend
    users_list = client.get("/api/invites").json()["users"]
    friend_user = next(u for u in users_list if u["username"] == "friend")
    reset_tok = client.post(f"/api/invites/users/{friend_user['id']}/reset-link").json()["token"]

    client.post("/api/auth/logout")
    r_reset = client.post("/api/auth/reset-by-token", json={"token": reset_tok, "new_password": "friendnewpass"})
    assert r_reset.status_code == 200
    assert r_reset.json()["user"]["username"] == "friend"
    # Token cannot be reused
    assert client.post("/api/auth/reset-by-token", json={"token": reset_tok, "new_password": "otherpass"}).status_code == 400

    # 12. Clear account data (history_only vs all) with password protection
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json={"username": "owner", "password": "newpassword99"}).status_code == 200

    # Wrong password rejected
    assert client.post("/api/auth/clear-data", json={"mode": "history_only", "password": "wrong"}).status_code == 400

    # history_only keeps manga titles but clears reading_history and zeroes chapters
    c_hist = client.post("/api/auth/clear-data", json={"mode": "history_only", "password": "newpassword99"}).json()
    assert c_hist["ok"] is True
    assert c_hist["deleted_history"] >= 1
    assert c_hist["deleted_manga"] == 0
    remaining = client.get("/api/manga").json()["items"]
    assert len(remaining) == 2
    assert all(m["current_chapter"] == 0 for m in remaining)
    assert client.get("/api/history").json()["items"] == []

    # Full clear removes all manga too while preserving account
    c_all = client.post("/api/auth/clear-data", json={"mode": "all", "password": "newpassword99"}).json()
    assert c_all["deleted_manga"] == 2
    assert client.get("/api/manga").json()["items"] == []
    assert client.get("/api/auth/me").status_code == 200
