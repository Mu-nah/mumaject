import sys
from pathlib import Path

# Ensure backend directory is always first on sys.path so local modules
# (ai, converter, recording, signing) are found even inside uvicorn's
# reloader worker subprocess, which may not inherit the working directory.
_backend_dir = str(Path(__file__).resolve().parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from dotenv import load_dotenv

import ai
import converter
import recording
import signing

load_dotenv(Path(__file__).resolve().parent / ".env")

app = FastAPI(title="Document Management API", version="1.0.0")

import os

_default_origins = ["http://localhost:5173", "http://localhost:3001", "http://localhost:3000"]
_env_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
_allowed_origins = _env_origins if _env_origins else _default_origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(signing.router,   prefix="/api/signing",   tags=["Signing"])
app.include_router(converter.router, prefix="/api/convert",  tags=["Converter"])
app.include_router(recording.router, prefix="/api/record",   tags=["Recording"])
app.include_router(ai.router,        prefix="/api/ai",        tags=["AI"])


@app.get("/health")
def health():
    return {"status": "healthy"}


_frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"

if _frontend_dist.exists():
    app.mount("/assets", StaticFiles(directory=str(_frontend_dist / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        candidate = _frontend_dist / full_path
        if candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(_frontend_dist / "index.html"))
else:
    @app.get("/")
    def root():
        return {"status": "ok", "message": "Document Management API running"}
