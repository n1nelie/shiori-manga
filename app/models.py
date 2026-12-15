from typing import Literal, Optional

from pydantic import BaseModel, Field

MediaType = Literal["manga", "manhwa", "manhua", "other"]
MangaStatus = Literal["reading", "planned", "paused", "completed", "dropped"]
ShareMode = Literal["off", "catalog", "full"]


class SetupRequest(BaseModel):
    username: str = Field(min_length=2, max_length=32, pattern=r"^[a-zA-Z0-9_.-]+$")
    display_name: str = Field(default="", max_length=60)
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class RegisterRequest(BaseModel):
    invite_code: str = Field(min_length=4, max_length=64)
    username: str = Field(min_length=2, max_length=32, pattern=r"^[a-zA-Z0-9_.-]+$")
    display_name: str = Field(default="", max_length=60)
    password: str = Field(min_length=6, max_length=128)


class ProfileUpdateRequest(BaseModel):
    display_name: str = Field(min_length=1, max_length=60)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


class RecoveryKeyRegenerateRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)


class RecoverWithKeyRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    recovery_key: str = Field(min_length=6, max_length=64)
    new_password: str = Field(min_length=6, max_length=128)


class ResetByTokenRequest(BaseModel):
    token: str = Field(min_length=8, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


class ClearDataRequest(BaseModel):
    mode: Literal["history_only", "all"] = "all"
    password: str = Field(min_length=1, max_length=128)


class InviteCreateRequest(BaseModel):
    note: str = Field(default="", max_length=100)
    max_uses: int = Field(default=1, ge=1, le=50)
    expires_days: Optional[int] = Field(default=14, ge=1, le=365)


class ShareSettingsRequest(BaseModel):
    share_mode: ShareMode


class MangaCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    alt_titles: str = Field(default="", max_length=400)
    media_type: MediaType = "manga"
    shikimori_id: Optional[str] = Field(default=None, max_length=32)
    cover_url: str = Field(default="", max_length=1000)
    status: MangaStatus = "reading"
    rating: Optional[int] = Field(default=None, ge=1, le=10)
    current_volume: Optional[float] = Field(default=None, ge=0, le=9999)
    current_chapter: float = Field(default=0, ge=0, le=99999)
    last_url: str = Field(default="", max_length=2000)
    last_source: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=2000)
    log_initial_history: bool = True


class MangaUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    alt_titles: Optional[str] = Field(default=None, max_length=400)
    media_type: Optional[MediaType] = None
    shikimori_id: Optional[str] = Field(default=None, max_length=32)
    cover_url: Optional[str] = Field(default=None, max_length=1000)
    status: Optional[MangaStatus] = None
    rating: Optional[int] = Field(default=None, ge=0, le=10)  # 0 clears rating
    current_volume: Optional[float] = Field(default=None, ge=-1, le=9999)  # -1 clears volume
    current_chapter: Optional[float] = Field(default=None, ge=0, le=99999)
    last_url: Optional[str] = Field(default=None, max_length=2000)
    last_source: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=2000)


class ChapterLogRequest(BaseModel):
    volume: Optional[float] = Field(default=None, ge=0, le=9999)
    chapter: float = Field(ge=0, le=99999)
    url: str = Field(default="", max_length=2000)
    source_name: str = Field(default="", max_length=120)
    note: str = Field(default="", max_length=500)
    read_at: Optional[str] = Field(default=None, max_length=40)
    update_status_if_planned: bool = True
    # Optional metadata merge when updating an existing title from Shikimori/URL
    cover_url: Optional[str] = Field(default=None, max_length=1000)
    replace_cover: bool = False
    shikimori_id: Optional[str] = Field(default=None, max_length=32)
    alt_titles: Optional[str] = Field(default=None, max_length=400)
    media_type: Optional[MediaType] = None


class HistoryUpdateRequest(BaseModel):
    volume: Optional[float] = Field(default=None, ge=-1, le=9999)  # -1 clears volume
    chapter: Optional[float] = Field(default=None, ge=0, le=99999)
    url: Optional[str] = Field(default=None, max_length=2000)
    source_name: Optional[str] = Field(default=None, max_length=120)
    note: Optional[str] = Field(default=None, max_length=500)
    read_at: Optional[str] = Field(default=None, max_length=40)


class ParseUrlRequest(BaseModel):
    url: str = Field(min_length=1, max_length=2000)
    shared_title: str = Field(default="", max_length=400)
    shared_text: str = Field(default="", max_length=1000)
