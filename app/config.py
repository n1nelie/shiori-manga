import os
import secrets
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent.parent


def _load_or_create_secret(data_dir: Path) -> str:
    env_secret = os.getenv("SECRET_KEY", "").strip()
    if env_secret:
        return env_secret
    secret_file = data_dir / ".secret_key"
    data_dir.mkdir(parents=True, exist_ok=True)
    if secret_file.exists():
        stored = secret_file.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = secrets.token_urlsafe(48)
    secret_file.write_text(generated, encoding="utf-8")
    try:
        os.chmod(secret_file, 0o600)
    except OSError:
        pass
    return generated


class Settings:
    def __init__(self) -> None:
        self.app_name: str = os.getenv("APP_NAME", "Shiori")
        raw_data_dir = os.getenv("DATA_DIR", str(BASE_DIR / "data"))
        self.data_dir: Path = Path(raw_data_dir).resolve()
        self.covers_dir: Path = self.data_dir / "covers"
        self.db_path: Path = self.data_dir / "shiori.db"
        self.static_dir: Path = BASE_DIR / "static"

        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.covers_dir.mkdir(parents=True, exist_ok=True)

        self.secret_key: str = _load_or_create_secret(self.data_dir)
        self.cookie_secure: bool = os.getenv("COOKIE_SECURE", "false").lower() in ("1", "true", "yes")
        self.session_max_age: int = 60 * 60 * 24 * 60  # 60 дней
        self.max_cover_bytes: int = 5 * 1024 * 1024  # 5 МБ


settings = Settings()
