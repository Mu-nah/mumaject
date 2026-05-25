from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Header, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse
from pydantic import BaseModel

router = APIRouter()

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
RECORDINGS_DIR = DATA_DIR / "recordings"
DB_PATH = DATA_DIR / "signing.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_AUDIO = {".webm", ".ogg", ".mp3", ".wav", ".m4a", ".mp4"}


def get_db():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS recordings (
            id          TEXT PRIMARY KEY,
            user_id     TEXT NOT NULL,
            title       TEXT NOT NULL DEFAULT 'Untitled Recording',
            filename    TEXT NOT NULL,
            duration    INTEGER DEFAULT 0,
            transcript  TEXT DEFAULT '',
            source      TEXT DEFAULT 'mic',
            created_at  TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()


init_db()


class RecordingUpdate(BaseModel):
    title: Optional[str] = None
    transcript: Optional[str] = None
    duration: Optional[int] = None


@router.post("/recordings")
async def upload_recording(
    file: UploadFile = File(...),
    title: str = Form("Untitled Recording"),
    duration: int = Form(0),
    transcript: str = Form(""),
    source: str = Form("mic"),
    x_user_id: str = Header(default="guest"),
):
    suffix = Path(file.filename or "audio.webm").suffix.lower() or ".webm"
    if suffix not in ALLOWED_AUDIO:
        suffix = ".webm"

    rec_id = str(uuid.uuid4())
    filename = f"{rec_id}{suffix}"
    dest = RECORDINGS_DIR / filename
    content = await file.read()
    dest.write_bytes(content)

    now = datetime.now(timezone.utc).isoformat()
    conn = get_db()
    conn.execute(
        "INSERT INTO recordings (id, user_id, title, filename, duration, transcript, source, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (rec_id, x_user_id, title.strip() or "Untitled Recording", filename, duration, transcript, source, now),
    )
    conn.commit()
    conn.close()

    return {
        "id": rec_id,
        "title": title,
        "duration": duration,
        "source": source,
        "created_at": now,
    }


@router.get("/recordings")
def list_recordings(x_user_id: str = Header(default="guest")):
    conn = get_db()
    rows = conn.execute(
        "SELECT id, title, duration, transcript, source, created_at FROM recordings "
        "WHERE user_id = ? ORDER BY created_at DESC",
        (x_user_id,),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@router.get("/recordings/{rec_id}/audio")
def get_recording_audio(rec_id: str, x_user_id: str = Header(default="guest")):
    conn = get_db()
    row = conn.execute(
        "SELECT filename, user_id FROM recordings WHERE id = ?", (rec_id,)
    ).fetchone()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="Recording not found")
    if row["user_id"] != x_user_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    path = RECORDINGS_DIR / row["filename"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="Audio file missing")

    suffix = path.suffix.lower()
    media_map = {
        ".webm": "audio/webm",
        ".ogg":  "audio/ogg",
        ".mp3":  "audio/mpeg",
        ".wav":  "audio/wav",
        ".m4a":  "audio/mp4",
        ".mp4":  "audio/mp4",
    }
    return FileResponse(path, media_type=media_map.get(suffix, "audio/webm"))


@router.patch("/recordings/{rec_id}")
def update_recording(rec_id: str, payload: RecordingUpdate, x_user_id: str = Header(default="guest")):
    conn = get_db()
    row = conn.execute(
        "SELECT id, user_id FROM recordings WHERE id = ?", (rec_id,)
    ).fetchone()

    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Recording not found")
    if row["user_id"] != x_user_id:
        conn.close()
        raise HTTPException(status_code=403, detail="Forbidden")

    updates = {}
    if payload.title is not None:
        updates["title"] = payload.title.strip() or "Untitled Recording"
    if payload.transcript is not None:
        updates["transcript"] = payload.transcript
    if payload.duration is not None:
        updates["duration"] = payload.duration

    if updates:
        set_clause = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(
            f"UPDATE recordings SET {set_clause} WHERE id = ?",
            (*updates.values(), rec_id),
        )
        conn.commit()

    conn.close()
    return {"ok": True}


@router.delete("/recordings/{rec_id}")
def delete_recording(rec_id: str, x_user_id: str = Header(default="guest")):
    conn = get_db()
    row = conn.execute(
        "SELECT filename, user_id FROM recordings WHERE id = ?", (rec_id,)
    ).fetchone()

    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Recording not found")
    if row["user_id"] != x_user_id:
        conn.close()
        raise HTTPException(status_code=403, detail="Forbidden")

    conn.execute("DELETE FROM recordings WHERE id = ?", (rec_id,))
    conn.commit()
    conn.close()

    path = RECORDINGS_DIR / row["filename"]
    if path.exists():
        path.unlink()

    return {"ok": True}
