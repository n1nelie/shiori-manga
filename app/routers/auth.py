from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.config import settings
from app.database import db_session
from app.models import (
    ClearDataRequest,
    LoginRequest,
    PasswordChangeRequest,
    ProfileUpdateRequest,
    RecoverWithKeyRequest,
    RegisterRequest,
    ResetByTokenRequest,
    SetupRequest,
)
from app.security import (
    check_auth_rate_limit,
    clear_auth_failures,
    clear_session_cookie,
    decrypt_secret_value,
    encrypt_secret_value,
    generate_recovery_key,
    get_current_user,
    get_optional_user,
    hash_password,
    normalize_recovery_key,
    record_auth_failure,
    set_session_cookie,
    utc_now_iso,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _has_any_user() -> bool:
    with db_session() as conn:
        row = conn.execute("SELECT 1 FROM users LIMIT 1").fetchone()
    return row is not None


@router.get("/status")
def auth_status(request: Request) -> dict:
    initialized = _has_any_user()
    user = get_optional_user(request)
    return {
        "app_name": settings.app_name,
        "initialized": initialized,
        "authenticated": user is not None,
        "user": user,
    }


@router.post("/setup", status_code=status.HTTP_201_CREATED)
def setup_admin(body: SetupRequest, request: Request, response: Response) -> dict:
    if _has_any_user():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Приложение уже настроено. Войдите или используйте инвайт-код.",
        )

    username = body.username.strip()
    display_name = (body.display_name or username).strip()
    now = utc_now_iso()
    pw_hash = hash_password(body.password)
    recovery_key = generate_recovery_key()
    recovery_hash = hash_password(normalize_recovery_key(recovery_key))
    recovery_enc = encrypt_secret_value(recovery_key)

    with db_session() as conn:
        if conn.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Приложение уже настроено.",
            )
        cur = conn.execute(
            """
            INSERT INTO users (username, display_name, password_hash, recovery_hash, recovery_key_enc, role, share_mode, created_at)
            VALUES (?, ?, ?, ?, ?, 'admin', 'off', ?)
            """,
            (username, display_name, pw_hash, recovery_hash, recovery_enc, now),
        )
        user_id = cur.lastrowid
        user = dict(
            conn.execute(
                "SELECT id, username, display_name, role, share_token, share_mode, created_at FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()
        )

    set_session_cookie(response, request, user_id)
    return {"user": user, "recovery_key": recovery_key}


@router.post("/login")
def login(body: LoginRequest, request: Request, response: Response) -> dict:
    check_auth_rate_limit(request, bucket="login")
    username = body.username.strip()
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ? COLLATE NOCASE",
            (username,),
        ).fetchone()

    if not row or not verify_password(body.password, row["password_hash"]):
        record_auth_failure(request, bucket="login")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный логин или пароль",
        )

    clear_auth_failures(request, bucket="login")
    set_session_cookie(response, request, row["id"])
    return {
        "user": {
            "id": row["id"],
            "username": row["username"],
            "display_name": row["display_name"],
            "role": row["role"],
            "share_token": row["share_token"],
            "share_mode": row["share_mode"],
            "created_at": row["created_at"],
        }
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_with_invite(body: RegisterRequest, request: Request, response: Response) -> dict:
    check_auth_rate_limit(request, bucket="register")
    code = body.invite_code.strip()
    username = body.username.strip()
    display_name = (body.display_name or username).strip()
    now = utc_now_iso()

    with db_session() as conn:
        invite = conn.execute("SELECT * FROM invites WHERE code = ?", (code,)).fetchone()
        if not invite or invite["revoked"]:
            record_auth_failure(request, bucket="register")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Недействительный или отозванный инвайт-код",
            )
        if invite["used_count"] >= invite["max_uses"]:
            record_auth_failure(request, bucket="register")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Лимит использований этого инвайт-кода исчерпан",
            )
        if invite["expires_at"]:
            exp = datetime.fromisoformat(invite["expires_at"].replace("Z", "+00:00"))
            if exp < datetime.now(timezone.utc):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Срок действия инвайт-кода истёк",
                )

        existing = conn.execute(
            "SELECT id FROM users WHERE username = ? COLLATE NOCASE",
            (username,),
        ).fetchone()
        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Пользователь с таким логином уже существует",
            )

        pw_hash = hash_password(body.password)
        recovery_key = generate_recovery_key()
        recovery_hash = hash_password(normalize_recovery_key(recovery_key))
        recovery_enc = encrypt_secret_value(recovery_key)

        cur = conn.execute(
            """
            INSERT INTO users (username, display_name, password_hash, recovery_hash, recovery_key_enc, role, share_mode, created_at)
            VALUES (?, ?, ?, ?, ?, 'user', 'off', ?)
            """,
            (username, display_name, pw_hash, recovery_hash, recovery_enc, now),
        )
        user_id = cur.lastrowid
        conn.execute(
            "UPDATE invites SET used_count = used_count + 1 WHERE id = ?",
            (invite["id"],),
        )
        user = dict(
            conn.execute(
                "SELECT id, username, display_name, role, share_token, share_mode, created_at FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()
        )

    clear_auth_failures(request, bucket="register")
    set_session_cookie(response, request, user_id)
    return {"user": user, "recovery_key": recovery_key}


@router.post("/recover")
def recover_with_key(body: RecoverWithKeyRequest, request: Request, response: Response) -> dict:
    check_auth_rate_limit(request, bucket="recover")
    username = body.username.strip()
    norm_key = normalize_recovery_key(body.recovery_key)

    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ? COLLATE NOCASE",
            (username,),
        ).fetchone()
        if not row or not row["recovery_hash"] or not verify_password(norm_key, row["recovery_hash"]):
            record_auth_failure(request, bucket="recover")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Неверный логин или код восстановления",
            )

        new_pw_hash = hash_password(body.new_password)
        new_recovery_key = generate_recovery_key()
        new_recovery_hash = hash_password(normalize_recovery_key(new_recovery_key))
        new_recovery_enc = encrypt_secret_value(new_recovery_key)
        conn.execute(
            "UPDATE users SET password_hash = ?, recovery_hash = ?, recovery_key_enc = ? WHERE id = ?",
            (new_pw_hash, new_recovery_hash, new_recovery_enc, row["id"]),
        )
        user = dict(
            conn.execute(
                "SELECT id, username, display_name, role, share_token, share_mode, created_at FROM users WHERE id = ?",
                (row["id"],),
            ).fetchone()
        )

    clear_auth_failures(request, bucket="recover")
    set_session_cookie(response, request, user["id"])
    return {"user": user, "recovery_key": new_recovery_key}


@router.post("/reset-by-token")
def reset_by_admin_token(body: ResetByTokenRequest, request: Request, response: Response) -> dict:
    check_auth_rate_limit(request, bucket="reset")
    token = body.token.strip()

    with db_session() as conn:
        rec = conn.execute(
            "SELECT * FROM password_resets WHERE token = ?",
            (token,),
        ).fetchone()
        if not rec or rec["used"]:
            record_auth_failure(request, bucket="reset")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Ссылка сброса недействительна или уже использована",
            )
        exp = datetime.fromisoformat(rec["expires_at"].replace("Z", "+00:00"))
        if exp < datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Срок действия ссылки сброса истёк (24 ч). Запросите новую у администратора.",
            )

        new_pw_hash = hash_password(body.new_password)
        new_recovery_key = generate_recovery_key()
        new_recovery_hash = hash_password(normalize_recovery_key(new_recovery_key))
        new_recovery_enc = encrypt_secret_value(new_recovery_key)
        conn.execute(
            "UPDATE users SET password_hash = ?, recovery_hash = ?, recovery_key_enc = ? WHERE id = ?",
            (new_pw_hash, new_recovery_hash, new_recovery_enc, rec["user_id"]),
        )
        conn.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (rec["id"],))
        user = dict(
            conn.execute(
                "SELECT id, username, display_name, role, share_token, share_mode, created_at FROM users WHERE id = ?",
                (rec["user_id"],),
            ).fetchone()
        )

    clear_auth_failures(request, bucket="reset")
    set_session_cookie(response, request, user["id"])
    return {"user": user, "recovery_key": new_recovery_key}


@router.get("/recovery-key")
def get_recovery_key(user: dict = Depends(get_current_user)) -> dict:
    with db_session() as conn:
        row = conn.execute(
            "SELECT recovery_key_enc FROM users WHERE id = ?",
            (user["id"],),
        ).fetchone()
        existing_enc = row["recovery_key_enc"] if row else ""
        key = decrypt_secret_value(existing_enc) if existing_enc else ""
        if not key:
            key = generate_recovery_key()
            new_hash = hash_password(normalize_recovery_key(key))
            new_enc = encrypt_secret_value(key)
            conn.execute(
                "UPDATE users SET recovery_hash = ?, recovery_key_enc = ? WHERE id = ?",
                (new_hash, new_enc, user["id"]),
            )
    return {"recovery_key": key}


@router.post("/recovery-key/regenerate")
def regenerate_recovery_key(user: dict = Depends(get_current_user)) -> dict:
    new_key = generate_recovery_key()
    new_hash = hash_password(normalize_recovery_key(new_key))
    new_enc = encrypt_secret_value(new_key)
    with db_session() as conn:
        conn.execute(
            "UPDATE users SET recovery_hash = ?, recovery_key_enc = ? WHERE id = ?",
            (new_hash, new_enc, user["id"]),
        )
    return {"recovery_key": new_key}


@router.post("/logout")
def logout(response: Response) -> dict:
    clear_session_cookie(response)
    return {"ok": True}


@router.get("/me")
def get_me(user: dict = Depends(get_current_user)) -> dict:
    return {"user": user}


@router.patch("/me")
def update_profile(body: ProfileUpdateRequest, user: dict = Depends(get_current_user)) -> dict:
    display_name = body.display_name.strip()
    with db_session() as conn:
        conn.execute(
            "UPDATE users SET display_name = ? WHERE id = ?",
            (display_name, user["id"]),
        )
        updated = dict(
            conn.execute(
                "SELECT id, username, display_name, role, share_token, share_mode, created_at FROM users WHERE id = ?",
                (user["id"],),
            ).fetchone()
        )
    return {"user": updated}


@router.post("/change-password")
def change_password(body: PasswordChangeRequest, user: dict = Depends(get_current_user)) -> dict:
    with db_session() as conn:
        row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not row or not verify_password(body.current_password, row["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Текущий пароль указан неверно",
            )
        new_hash = hash_password(body.new_password)
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (new_hash, user["id"]))
    return {"ok": True}


@router.post("/clear-data")
def clear_account_data(body: ClearDataRequest, user: dict = Depends(get_current_user)) -> dict:
    with db_session() as conn:
        row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not row or not verify_password(body.password, row["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Пароль указан неверно — очистка отменена",
            )

        hist_res = conn.execute("DELETE FROM reading_history WHERE user_id = ?", (user["id"],))
        deleted_history = hist_res.rowcount
        deleted_manga = 0

        if body.mode == "all":
            manga_res = conn.execute("DELETE FROM manga WHERE user_id = ?", (user["id"],))
            deleted_manga = manga_res.rowcount
        else:
            now = utc_now_iso()
            conn.execute(
                """
                UPDATE manga
                SET current_volume = NULL, current_chapter = 0, last_url = '',
                    last_source = '', last_read_at = NULL, updated_at = ?
                WHERE user_id = ?
                """,
                (now, user["id"]),
            )

    return {
        "ok": True,
        "mode": body.mode,
        "deleted_manga": deleted_manga,
        "deleted_history": deleted_history,
    }
