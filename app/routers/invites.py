import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status

from app.database import db_session
from app.models import InviteCreateRequest
from app.security import require_admin, utc_now_iso

router = APIRouter(prefix="/api/invites", tags=["invites"])


@router.get("")
def list_invites(admin: dict = Depends(require_admin)) -> dict:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT id, code, note, max_uses, used_count, expires_at, revoked, created_at
            FROM invites
            ORDER BY created_at DESC
            """
        ).fetchall()
        users = conn.execute(
            "SELECT id, username, display_name, role, created_at FROM users ORDER BY created_at ASC"
        ).fetchall()
    return {
        "invites": [dict(r) for r in rows],
        "users": [dict(u) for u in users],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_invite(body: InviteCreateRequest, admin: dict = Depends(require_admin)) -> dict:
    code = secrets.token_urlsafe(8).replace("-", "").replace("_", "")[:12]
    now = utc_now_iso()
    expires_at = None
    if body.expires_days:
        expires_at = (
            datetime.now(timezone.utc) + timedelta(days=body.expires_days)
        ).strftime("%Y-%m-%dT%H:%M:%SZ")

    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO invites (code, created_by, note, max_uses, used_count, expires_at, revoked, created_at)
            VALUES (?, ?, ?, ?, 0, ?, 0, ?)
            """,
            (code, admin["id"], body.note.strip(), body.max_uses, expires_at, now),
        )
        invite = dict(
            conn.execute(
                "SELECT id, code, note, max_uses, used_count, expires_at, revoked, created_at FROM invites WHERE id = ?",
                (cur.lastrowid,),
            ).fetchone()
        )
    return {"invite": invite}


@router.delete("/{invite_id}")
def revoke_invite(invite_id: int, admin: dict = Depends(require_admin)) -> dict:
    with db_session() as conn:
        res = conn.execute(
            "UPDATE invites SET revoked = 1 WHERE id = ?",
            (invite_id,),
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Инвайт не найден")
    return {"ok": True}


@router.post("/users/{user_id}/reset-link", status_code=status.HTTP_201_CREATED)
def create_user_reset_link(user_id: int, admin: dict = Depends(require_admin)) -> dict:
    now = utc_now_iso()
    expires_at = (datetime.now(timezone.utc) + timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
    token = secrets.token_urlsafe(20)

    with db_session() as conn:
        target = conn.execute(
            "SELECT id, username, display_name FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not target:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пользователь не найден")

        # Invalidate previous unused reset tokens for this user
        conn.execute("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", (user_id,))
        conn.execute(
            """
            INSERT INTO password_resets (user_id, token, created_by, expires_at, used, created_at)
            VALUES (?, ?, ?, ?, 0, ?)
            """,
            (user_id, token, admin["id"], expires_at, now),
        )

    return {
        "token": token,
        "username": target["username"],
        "display_name": target["display_name"],
        "expires_at": expires_at,
    }
