import base64
import hashlib
import hmac
import json
import secrets
import time
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import Depends, HTTPException, Request, Response, status

from app.config import settings
from app.database import db_session

SESSION_COOKIE_NAME = "shiori_session"
PBKDF2_ITERATIONS = 310_000

# In-memory sliding window rate limiter for auth endpoints
_AUTH_ATTEMPTS: dict[str, list[float]] = defaultdict(list)
AUTH_RATE_WINDOW_SEC = 300  # 5 минут
AUTH_RATE_MAX_ATTEMPTS = 12


def get_client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if fwd:
        return fwd
    return request.client.host if request.client else "unknown"


def check_auth_rate_limit(request: Request, bucket: str = "auth") -> None:
    key = f"{bucket}:{get_client_ip(request)}"
    now = time.time()
    recent = [ts for ts in _AUTH_ATTEMPTS[key] if now - ts < AUTH_RATE_WINDOW_SEC]
    _AUTH_ATTEMPTS[key] = recent
    if len(recent) >= AUTH_RATE_MAX_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Слишком много попыток. Подождите несколько минут и попробуйте снова.",
        )


def record_auth_failure(request: Request, bucket: str = "auth") -> None:
    key = f"{bucket}:{get_client_ip(request)}"
    _AUTH_ATTEMPTS[key].append(time.time())


def clear_auth_failures(request: Request, bucket: str = "auth") -> None:
    key = f"{bucket}:{get_client_ip(request)}"
    _AUTH_ATTEMPTS.pop(key, None)


def generate_recovery_key() -> str:
    """Generates a human-readable recovery code like SHIORI-A9K2-M4X8-P7Q1."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    parts = ["".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(3)]
    return f"SHIORI-{'-'.join(parts)}"


def normalize_recovery_key(key: str) -> str:
    return "".join(ch for ch in (key or "").upper() if ch.isalnum())


def _derive_stream(nonce: bytes, length: int) -> bytes:
    key_bytes = hashlib.sha256(f"enc:{settings.secret_key}".encode("utf-8")).digest()
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(key_bytes + nonce + counter.to_bytes(4, "big")).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_secret_value(plaintext: str) -> str:
    """Authenticated symmetric encryption (SHA-256 CTR + HMAC-SHA256) using server SECRET_KEY."""
    if not plaintext:
        return ""
    raw = plaintext.encode("utf-8")
    nonce = secrets.token_bytes(16)
    stream = _derive_stream(nonce, len(raw))
    ct = bytes(a ^ b for a, b in zip(raw, stream))
    mac_key = hashlib.sha256(f"mac:{settings.secret_key}".encode("utf-8")).digest()
    mac = hmac.new(mac_key, nonce + ct, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(nonce + mac + ct).decode("ascii")


def decrypt_secret_value(token: str) -> str:
    if not token:
        return ""
    try:
        blob = base64.urlsafe_b64decode(token.encode("ascii"))
        if len(blob) < 49:
            return ""
        nonce, mac, ct = blob[:16], blob[16:48], blob[48:]
        mac_key = hashlib.sha256(f"mac:{settings.secret_key}".encode("utf-8")).digest()
        expected = hmac.new(mac_key, nonce + ct, hashlib.sha256).digest()
        if not hmac.compare_digest(mac, expected):
            return ""
        stream = _derive_stream(nonce, len(ct))
        raw = bytes(a ^ b for a, b in zip(ct, stream))
        return raw.decode("utf-8")
    except Exception:
        return ""


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iter_str, salt_b64, dk_b64 = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(dk_b64)
        computed = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(computed, expected)
    except Exception:
        return False


def _sign(payload_b64: str) -> str:
    return hmac.new(
        settings.secret_key.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()


def create_session_token(user_id: int) -> str:
    payload = {
        "uid": user_id,
        "exp": int(time.time()) + settings.session_max_age,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    payload_b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = _sign(payload_b64)
    return f"{payload_b64}.{sig}"


def parse_session_token(token: str) -> Optional[int]:
    if not token or "." not in token:
        return None
    try:
        payload_b64, sig = token.split(".", 1)
        expected_sig = _sign(payload_b64)
        if not hmac.compare_digest(sig, expected_sig):
            return None
        padding = "=" * (-len(payload_b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(payload_b64 + padding))
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        uid = int(data["uid"])
        return uid
    except Exception:
        return None


def set_session_cookie(response: Response, request: Request, user_id: int) -> None:
    token = create_session_token(user_id)
    is_https = (
        settings.cookie_secure
        or request.url.scheme == "https"
        or request.headers.get("x-forwarded-proto", "").lower() == "https"
    )
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=settings.session_max_age,
        httponly=True,
        samesite="lax",
        secure=is_https,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")


def get_optional_user(request: Request) -> Optional[dict[str, Any]]:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        return None
    user_id = parse_session_token(token)
    if not user_id:
        return None
    with db_session() as conn:
        row = conn.execute(
            "SELECT id, username, display_name, role, share_token, share_mode, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
    return dict(row) if row else None


def get_current_user(request: Request) -> dict[str, Any]:
    user = get_optional_user(request)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Требуется авторизация",
        )
    return user


def require_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Доступ только для администратора",
        )
    return user
