from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import init_db
from app.routers import auth, invites, manga, parse, share


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title=f"{settings.app_name} — Manga & Manhwa Tracker",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)

app.include_router(auth.router)
app.include_router(invites.router)
app.include_router(manga.router)
app.include_router(parse.router)
app.include_router(share.router)


@app.get("/api/health")
def health_check() -> dict:
    return {"status": "ok", "app": settings.app_name}


@app.get("/robots.txt", response_class=PlainTextResponse)
def robots_txt() -> str:
    return "User-agent: *\nDisallow: /\n"


@app.get("/manifest.webmanifest")
def manifest_file() -> FileResponse:
    return FileResponse(
        settings.static_dir / "manifest.webmanifest",
        media_type="application/manifest+json",
    )


@app.get("/sw.js")
def service_worker_file() -> FileResponse:
    return FileResponse(
        settings.static_dir / "sw.js",
        media_type="application/javascript",
        headers={"Cache-Control": "no-cache"},
    )


# Mount cached covers and static assets
app.mount("/covers", StaticFiles(directory=str(settings.covers_dir)), name="covers")
app.mount("/static", StaticFiles(directory=str(settings.static_dir)), name="static")


@app.get("/{full_path:path}")
def spa_fallback(full_path: str, request: Request) -> FileResponse:
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Endpoint not found")
    return FileResponse(
        settings.static_dir / "index.html",
        headers={"X-Robots-Tag": "noindex, nofollow"},
    )
