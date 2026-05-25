from __future__ import annotations

import json
import os
import sqlite3
import smtplib
import hashlib
import secrets
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, EmailStr, Field

router = APIRouter()

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
TEMPLATES_DIR = DATA_DIR / "templates"
DB_PATH = DATA_DIR / "signing.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)


class SignerInput(BaseModel):
    name: Optional[str] = None
    email: EmailStr
    role: Optional[str] = None


class SubmissionCreate(BaseModel):
    template_id: int
    message: Optional[str] = None
    send_email: bool = True
    preserve_order: bool = False
    submitters: list[SignerInput] = Field(min_length=1)


class SubmissionStatusUpdate(BaseModel):
    status: str


class TemplateField(BaseModel):
    id: str
    type: str
    page: int = Field(ge=1)
    x: float = Field(ge=0, le=100)
    y: float = Field(ge=0, le=100)
    width: float = Field(ge=1, le=100)
    height: float = Field(ge=1, le=100)
    required: bool = True
    label: Optional[str] = None
    assignee: Optional[str] = "Signer"


class TemplateFieldsPayload(BaseModel):
    fields: list[TemplateField]


class SignerCompletePayload(BaseModel):
    values: dict = Field(default_factory=dict)


class SignupPayload(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    name: Optional[str] = Field(default=None, max_length=120)
    migrate_guest_data: bool = True


class LoginPayload(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class GoogleAuthPayload(BaseModel):
    id_token: str


ALLOWED_STATUSES = {"pending", "in_progress", "completed", "declined", "expired", "archived"}
DEFAULT_USER_ID = "default"


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def get_user_id(
    x_user_id: Optional[str] = Header(default=None, alias="X-User-Id"),
    x_owner_id: Optional[str] = Header(default=None, alias="X-Owner-Id"),
) -> str:
    candidate = (x_user_id or x_owner_id or "").strip()
    return candidate or DEFAULT_USER_ID


def normalize_email(value: str) -> str:
    return value.strip().lower()


def make_user_id() -> str:
    return f"user-{uuid.uuid4().hex}"


def hash_password(password: str, salt: Optional[str] = None) -> str:
    effective_salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), effective_salt.encode("utf-8"), 120_000).hex()
    return f"{effective_salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    if "$" not in stored_hash:
        return False
    salt, expected = stored_hash.split("$", 1)
    actual = hash_password(password, salt).split("$", 1)[1]
    return secrets.compare_digest(actual, expected)


def init_db() -> None:
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        """
            CREATE TABLE IF NOT EXISTS templates (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_id TEXT NOT NULL DEFAULT 'default',
                name TEXT NOT NULL,
                original_filename TEXT NOT NULL,
                storage_filename TEXT NOT NULL,
                created_at TEXT NOT NULL,
                fields_json TEXT NOT NULL DEFAULT '[]'
        )
        """
    )
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            name TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS submissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            template_id INTEGER NOT NULL,
            message TEXT,
            send_email INTEGER NOT NULL DEFAULT 1,
            preserve_order INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (template_id) REFERENCES templates(id)
        )
        """
    )
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS submitters (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            submission_id INTEGER NOT NULL,
            name TEXT,
            email TEXT NOT NULL,
            role TEXT,
            sign_order INTEGER NOT NULL DEFAULT 1,
            invite_sent_at TEXT,
            status TEXT NOT NULL,
            signed_at TEXT,
            token TEXT NOT NULL,
            FOREIGN KEY (submission_id) REFERENCES submissions(id)
        )
        """
    )
    conn.commit()
    # Lightweight migration for existing databases created before fields_json existed.
    cur.execute("PRAGMA table_info(templates)")
    template_columns = {row["name"] for row in cur.fetchall()}
    if "owner_id" not in template_columns:
        cur.execute("ALTER TABLE templates ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'default'")
        conn.commit()
        cur.execute("UPDATE templates SET owner_id = 'default' WHERE owner_id IS NULL OR TRIM(owner_id) = ''")
        conn.commit()
    if "fields_json" not in template_columns:
        cur.execute("ALTER TABLE templates ADD COLUMN fields_json TEXT NOT NULL DEFAULT '[]'")
        conn.commit()
    cur.execute("PRAGMA table_info(submissions)")
    submission_columns = {row["name"] for row in cur.fetchall()}
    if "send_email" not in submission_columns:
        cur.execute("ALTER TABLE submissions ADD COLUMN send_email INTEGER NOT NULL DEFAULT 1")
        conn.commit()
    if "preserve_order" not in submission_columns:
        cur.execute("ALTER TABLE submissions ADD COLUMN preserve_order INTEGER NOT NULL DEFAULT 0")
        conn.commit()
    cur.execute("PRAGMA table_info(submitters)")
    submitter_columns = {row["name"] for row in cur.fetchall()}
    if "sign_order" not in submitter_columns:
        cur.execute("ALTER TABLE submitters ADD COLUMN sign_order INTEGER NOT NULL DEFAULT 1")
        conn.commit()
    if "invite_sent_at" not in submitter_columns:
        cur.execute("ALTER TABLE submitters ADD COLUMN invite_sent_at TEXT")
        conn.commit()
    conn.close()


def normalize_submission(row: sqlite3.Row, submitters: list[dict], template_name: str) -> dict:
    return {
        "id": row["id"],
        "template_id": row["template_id"],
        "template": {"id": row["template_id"], "name": template_name},
        "message": row["message"],
        "send_email": bool(row["send_email"]) if "send_email" in row.keys() else True,
        "preserve_order": bool(row["preserve_order"]) if "preserve_order" in row.keys() else False,
        "status": row["status"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "submitters": submitters,
    }


def parse_fields_json(raw: str) -> list[dict]:
    try:
        parsed = json.loads(raw or "[]")
        if isinstance(parsed, list):
            return parsed
    except json.JSONDecodeError:
        pass
    return []


def extract_parties_from_fields(fields: list[dict]) -> list[str]:
    parties: list[str] = []
    for field in fields:
        party = (field.get("assignee") or "").strip()
        if party and party not in parties:
            parties.append(party)
    if not parties:
        parties = ["First Party"]
    return parties


def can_access_template_with_token(conn: sqlite3.Connection, template_id: int, token: str) -> bool:
    cur = conn.cursor()
    cur.execute(
        """
        SELECT 1
        FROM submitters sb
        JOIN submissions s ON s.id = sb.submission_id
        WHERE sb.token = ? AND s.template_id = ?
        LIMIT 1
        """,
        (token, template_id),
    )
    return cur.fetchone() is not None


def get_frontend_base_url() -> str:
    return os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")


def get_sign_link(token: str) -> str:
    return f"{get_frontend_base_url()}/sign/{token}"


def send_sign_invite_email(
    recipient_email: str,
    signer_name: Optional[str],
    template_name: str,
    message: Optional[str],
    sign_link: str,
) -> bool:
    smtp_host = os.getenv("SMTP_HOST")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER")
    smtp_password = os.getenv("SMTP_PASSWORD")
    smtp_from = os.getenv("SMTP_FROM", smtp_user or "no-reply@document-manager.local")
    use_tls = os.getenv("SMTP_USE_TLS", "true").lower() in {"1", "true", "yes"}

    if not smtp_host:
        return False

    display_name = signer_name or recipient_email
    email_message = EmailMessage()
    email_message["Subject"] = f"Signature requested: {template_name}"
    email_message["From"] = smtp_from
    email_message["To"] = recipient_email
    email_message.set_content(
        "\n".join(
            [
                f"Hello {display_name},",
                "",
                f"You have been invited to sign: {template_name}",
                f"Open this secure link to review and sign: {sign_link}",
                "",
                f"Message: {message}" if message else "",
                "",
                "If you were not expecting this invite, you can ignore this email.",
            ]
        ).strip()
    )

    with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as smtp:
        if use_tls:
            smtp.starttls()
        if smtp_user and smtp_password:
            smtp.login(smtp_user, smtp_password)
        smtp.send_message(email_message)

    return True


def refresh_submission_status(conn: sqlite3.Connection, submission_id: int) -> str:
    cur = conn.cursor()
    cur.execute(
        "SELECT status FROM submitters WHERE submission_id = ? ORDER BY id ASC",
        (submission_id,),
    )
    signer_statuses = [row["status"] for row in cur.fetchall()]

    if not signer_statuses:
        new_status = "pending"
    elif any(status == "declined" for status in signer_statuses):
        new_status = "declined"
    elif all(status == "completed" for status in signer_statuses):
        new_status = "completed"
    elif any(status in {"in_progress", "completed"} for status in signer_statuses):
        new_status = "in_progress"
    else:
        new_status = "pending"

    cur.execute(
        "UPDATE submissions SET status = ?, updated_at = ? WHERE id = ?",
        (new_status, utc_now(), submission_id),
    )
    conn.commit()
    return new_status


def send_invite_for_submitter(
    conn: sqlite3.Connection,
    submission_id: int,
    submitter_id: int,
    template_name: str,
    message: Optional[str],
) -> tuple[bool, Optional[str]]:
    cur = conn.cursor()
    cur.execute(
        """
        SELECT id, name, email, token
        FROM submitters
        WHERE id = ? AND submission_id = ?
        """,
        (submitter_id, submission_id),
    )
    row = cur.fetchone()
    if not row:
        return (False, "Submitter not found")

    try:
        invite_link = get_sign_link(row["token"])
        sent = send_sign_invite_email(
            recipient_email=row["email"],
            signer_name=row["name"],
            template_name=template_name,
            message=message,
            sign_link=invite_link,
        )
        if sent:
            cur.execute(
                "UPDATE submitters SET invite_sent_at = COALESCE(invite_sent_at, ?) WHERE id = ?",
                (utc_now(), submitter_id),
            )
            conn.commit()
        return (sent, None if sent else "SMTP not configured")
    except Exception as exc:
        return (False, str(exc))


def dispatch_next_ordered_invite(conn: sqlite3.Connection, submission_id: int, template_name: str, message: Optional[str]) -> Optional[dict]:
    cur = conn.cursor()
    cur.execute(
        """
        SELECT id, email, token
        FROM submitters
        WHERE submission_id = ?
          AND status = 'pending'
          AND invite_sent_at IS NULL
        ORDER BY sign_order ASC, id ASC
        LIMIT 1
        """,
        (submission_id,),
    )
    next_submitter = cur.fetchone()
    if not next_submitter:
        return None

    sent, error = send_invite_for_submitter(conn, submission_id, next_submitter["id"], template_name, message)
    return {
        "email": next_submitter["email"],
        "invite_sent": sent,
        "invite_error": error,
        "invite_link": get_sign_link(next_submitter["token"]),
    }


init_db()


@router.post("/auth/signup")
def signup(payload: SignupPayload, user_id: str = Depends(get_user_id)):
    email = normalize_email(payload.email)
    password_hash = hash_password(payload.password)
    created_at = utc_now()
    next_user_id = make_user_id()

    conn = get_conn()
    cur = conn.cursor()
    cur.execute("SELECT id FROM users WHERE email = ?", (email,))
    if cur.fetchone():
        conn.close()
        raise HTTPException(status_code=409, detail="Email already exists")

    cur.execute(
        """
        INSERT INTO users (id, email, password_hash, name, created_at)
        VALUES (?, ?, ?, ?, ?)
        """,
        (next_user_id, email, password_hash, (payload.name or "").strip() or None, created_at),
    )

    migrated_templates = 0
    if payload.migrate_guest_data and user_id and user_id not in {DEFAULT_USER_ID, next_user_id}:
        cur.execute(
            "UPDATE templates SET owner_id = ? WHERE COALESCE(owner_id, 'default') = ?",
            (next_user_id, user_id),
        )
        migrated_templates = cur.rowcount

    conn.commit()
    conn.close()

    return {
        "user": {"id": next_user_id, "email": email, "name": (payload.name or "").strip() or None, "created_at": created_at},
        "migrated_templates": migrated_templates,
    }


@router.post("/auth/login")
def login(payload: LoginPayload):
    email = normalize_email(payload.email)
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("SELECT id, email, password_hash, name, created_at FROM users WHERE email = ?", (email,))
    row = cur.fetchone()
    conn.close()

    if not row or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    return {
        "user": {
            "id": row["id"],
            "email": row["email"],
            "name": row["name"],
            "created_at": row["created_at"],
        }
    }


@router.get("/auth/me")
def me(user_id: str = Depends(get_user_id)):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("SELECT id, email, name, created_at FROM users WHERE id = ?", (user_id,))
    row = cur.fetchone()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="User not found")

    return {"user": dict(row)}


@router.post("/auth/google")
def google_auth(payload: GoogleAuthPayload, user_id: str = Depends(get_user_id)):
    client_id = (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    if not client_id:
        raise HTTPException(status_code=500, detail="Google auth is not configured on server")

    try:
        from google.auth.transport import requests as google_requests
        from google.oauth2 import id_token as google_id_token
        claims = google_id_token.verify_oauth2_token(
            payload.id_token,
            google_requests.Request(),
            audience=client_id,
        )
    except ImportError:
        raise HTTPException(status_code=500, detail="Google auth library not installed on server")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid Google token")

    email = normalize_email(str(claims.get("email") or ""))
    if not email:
        raise HTTPException(status_code=400, detail="Google account email is unavailable")

    if not bool(claims.get("email_verified")):
        raise HTTPException(status_code=400, detail="Google email is not verified")

    name = (str(claims.get("name") or "").strip() or None)
    now = utc_now()

    conn = get_conn()
    cur = conn.cursor()
    cur.execute("SELECT id, email, name, created_at FROM users WHERE email = ?", (email,))
    row = cur.fetchone()

    if row:
        profile_user_id = row["id"]
        if name and name != row["name"]:
            cur.execute("UPDATE users SET name = ? WHERE id = ?", (name, profile_user_id))
        created_at = row["created_at"]
    else:
        profile_user_id = make_user_id()
        created_at = now
        cur.execute(
            """
            INSERT INTO users (id, email, password_hash, name, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (profile_user_id, email, hash_password(secrets.token_urlsafe(32)), name, created_at),
        )

    migrated_templates = 0
    if user_id and user_id not in {DEFAULT_USER_ID, profile_user_id}:
        cur.execute(
            "UPDATE templates SET owner_id = ? WHERE COALESCE(owner_id, 'default') = ?",
            (profile_user_id, user_id),
        )
        migrated_templates = cur.rowcount

    conn.commit()
    conn.close()

    return {
        "user": {
            "id": profile_user_id,
            "email": email,
            "name": name,
            "created_at": created_at,
        },
        "migrated_templates": migrated_templates,
    }


@router.get("/templates")
def list_templates(q: Optional[str] = Query(default=None), user_id: str = Depends(get_user_id)):
    conn = get_conn()
    cur = conn.cursor()

    if q:
        cur.execute(
            """
            SELECT id, owner_id, name, original_filename, created_at, fields_json
            FROM templates
            WHERE COALESCE(owner_id, 'default') = ? AND (name LIKE ? OR original_filename LIKE ?)
            ORDER BY id DESC
            """,
            (user_id, f"%{q}%", f"%{q}%"),
        )
    else:
        cur.execute(
            """
            SELECT id, owner_id, name, original_filename, created_at, fields_json
            FROM templates
            WHERE COALESCE(owner_id, 'default') = ?
            ORDER BY id DESC
            """,
            (user_id,),
        )

    rows = cur.fetchall()
    conn.close()

    data: list[dict] = []
    for row in rows:
        fields = parse_fields_json(row["fields_json"]) if "fields_json" in row.keys() else []
        parties = extract_parties_from_fields(fields)
        data.append(
                {
                    "id": row["id"],
                    "owner_id": row["owner_id"] if "owner_id" in row.keys() else DEFAULT_USER_ID,
                    "name": row["name"],
                    "original_filename": row["original_filename"],
                    "created_at": row["created_at"],
                "fields": fields,
                "parties": parties,
                "signee_count": len(parties),
            }
        )

    return {"data": data}


@router.post("/templates")
async def create_template(
    file: UploadFile = File(...),
    name: Optional[str] = Form(default=None),
    user_id: str = Depends(get_user_id),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="File is required")

    extension = Path(file.filename).suffix.lower()
    if extension != ".pdf":
        raise HTTPException(status_code=400, detail="Only PDF templates are supported")

    template_name = name.strip() if name else Path(file.filename).stem
    storage_filename = f"{uuid.uuid4().hex}{extension}"
    storage_path = TEMPLATES_DIR / storage_filename

    content = await file.read()
    storage_path.write_bytes(content)

    created_at = utc_now()
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO templates (owner_id, name, original_filename, storage_filename, created_at, fields_json)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (user_id, template_name, file.filename, storage_filename, created_at, "[]"),
    )
    template_id = cur.lastrowid
    conn.commit()
    conn.close()

    return {
        "id": template_id,
        "owner_id": user_id,
        "name": template_name,
        "original_filename": file.filename,
        "created_at": created_at,
        "fields": [],
    }


@router.get("/templates/{template_id}/download")
def download_template(
    template_id: int,
    token: Optional[str] = Query(default=None),
    user_id: str = Depends(get_user_id),
):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "SELECT original_filename, storage_filename, owner_id FROM templates WHERE id = ?",
        (template_id,),
    )
    row = cur.fetchone()

    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Template not found")

    is_owner = (row["owner_id"] if "owner_id" in row.keys() else DEFAULT_USER_ID) == user_id
    can_access_via_token = bool(token) and can_access_template_with_token(conn, template_id, token)
    conn.close()
    if not is_owner and not can_access_via_token:
        raise HTTPException(status_code=403, detail="Not allowed to access this template")

    file_path = TEMPLATES_DIR / row["storage_filename"]
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Template file not found")

    return FileResponse(path=file_path, filename=row["original_filename"], media_type="application/pdf")


@router.get("/templates/{template_id}/fields")
def get_template_fields(template_id: int, user_id: str = Depends(get_user_id)):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("SELECT id, fields_json FROM templates WHERE id = ? AND COALESCE(owner_id, 'default') = ?", (template_id, user_id))
    row = cur.fetchone()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="Template not found")

    fields = parse_fields_json(row["fields_json"])
    parties = extract_parties_from_fields(fields)
    return {"template_id": template_id, "fields": fields, "parties": parties, "signee_count": len(parties)}


@router.put("/templates/{template_id}/fields")
def update_template_fields(template_id: int, payload: TemplateFieldsPayload, user_id: str = Depends(get_user_id)):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("SELECT id FROM templates WHERE id = ? AND COALESCE(owner_id, 'default') = ?", (template_id, user_id))
    row = cur.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Template not found")

    fields_json = json.dumps([field.model_dump() for field in payload.fields])
    cur.execute("UPDATE templates SET fields_json = ? WHERE id = ?", (fields_json, template_id))
    conn.commit()
    conn.close()

    return {"ok": True, "template_id": template_id, "fields": payload.fields}


@router.delete("/templates/{template_id}")
def delete_template(template_id: int, user_id: str = Depends(get_user_id)):
    conn = get_conn()
    cur = conn.cursor()

    cur.execute("SELECT storage_filename FROM templates WHERE id = ? AND COALESCE(owner_id, 'default') = ?", (template_id, user_id))
    template_row = cur.fetchone()
    if not template_row:
        conn.close()
        raise HTTPException(status_code=404, detail="Template not found")

    cur.execute("SELECT COUNT(*) AS total FROM submissions WHERE template_id = ?", (template_id,))
    usage_count = cur.fetchone()["total"]
    if usage_count > 0:
        conn.close()
        raise HTTPException(status_code=400, detail="Cannot delete template with existing submissions")

    cur.execute("DELETE FROM templates WHERE id = ?", (template_id,))
    conn.commit()
    conn.close()

    path = TEMPLATES_DIR / template_row["storage_filename"]
    if path.exists():
        path.unlink()

    return {"ok": True}


@router.post("/submissions")
def create_submission(payload: SubmissionCreate, user_id: str = Depends(get_user_id)):
    conn = get_conn()
    cur = conn.cursor()

    cur.execute("SELECT id, name FROM templates WHERE id = ? AND COALESCE(owner_id, 'default') = ?", (payload.template_id, user_id))
    template = cur.fetchone()
    if not template:
        conn.close()
        raise HTTPException(status_code=404, detail="Template not found")

    timestamp = utc_now()
    status = "pending"

    cur.execute(
        """
        INSERT INTO submissions (template_id, message, send_email, preserve_order, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (payload.template_id, payload.message, 1 if payload.send_email else 0, 1 if payload.preserve_order else 0, status, timestamp, timestamp),
    )
    submission_id = cur.lastrowid

    submitters_data: list[dict] = []
    invite_results: list[dict] = []
    for index, submitter in enumerate(payload.submitters, start=1):
        token = uuid.uuid4().hex
        invite_link = get_sign_link(token)
        cur.execute(
            """
            INSERT INTO submitters (submission_id, name, email, role, sign_order, invite_sent_at, status, signed_at, token)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (submission_id, submitter.name, submitter.email, submitter.role, index, None, "pending", None, token),
        )
        submitter_id = cur.lastrowid
        submitters_data.append(
            {
                "id": submitter_id,
                "name": submitter.name,
                "email": submitter.email,
                "role": submitter.role,
                "sign_order": index,
                "status": "pending",
                "signed_at": None,
                "token": token,
                "invite_link": invite_link,
            }
        )

        invite_sent = False
        invite_error: Optional[str] = None
        should_send_now = payload.send_email and (not payload.preserve_order or index == 1)
        if should_send_now:
            invite_sent, invite_error = send_invite_for_submitter(
                conn=conn,
                submission_id=submission_id,
                submitter_id=submitter_id,
                template_name=template["name"],
                message=payload.message,
            )
        elif payload.send_email and payload.preserve_order:
            invite_error = "Queued until previous signer completes"

        invite_results.append(
            {
                "email": submitter.email,
                "sign_order": index,
                "invite_sent": invite_sent,
                "invite_error": invite_error,
                "invite_link": invite_link,
            }
        )

    conn.commit()
    conn.close()

    return {
        "id": submission_id,
        "template": {"id": template["id"], "name": template["name"]},
        "status": status,
        "message": payload.message,
        "send_email": payload.send_email,
        "preserve_order": payload.preserve_order,
        "created_at": timestamp,
        "updated_at": timestamp,
        "submitters": submitters_data,
        "invites": invite_results,
    }


@router.get("/submissions")
def list_submissions(
    page: int = Query(default=1, ge=1),
    q: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    user_id: str = Depends(get_user_id),
):
    per_page = 10
    offset = (page - 1) * per_page

    where_parts: list[str] = ["COALESCE(t.owner_id, 'default') = ?"]
    args: list[object] = [user_id]

    if status:
        where_parts.append("s.status = ?")
        args.append(status)

    if q:
        where_parts.append("(t.name LIKE ? OR EXISTS (SELECT 1 FROM submitters sb WHERE sb.submission_id = s.id AND (sb.email LIKE ? OR sb.name LIKE ?)))")
        args.extend([f"%{q}%", f"%{q}%", f"%{q}%"])

    where_clause = f"WHERE {' AND '.join(where_parts)}" if where_parts else ""

    conn = get_conn()
    cur = conn.cursor()

    cur.execute(
        f"""
        SELECT s.id, s.template_id, s.message, s.status, s.created_at, s.updated_at, t.name AS template_name
               ,s.send_email, s.preserve_order
        FROM submissions s
        JOIN templates t ON t.id = s.template_id
        {where_clause}
        ORDER BY s.id DESC
        LIMIT ? OFFSET ?
        """,
        (*args, per_page, offset),
    )
    rows = cur.fetchall()

    data: list[dict] = []
    for row in rows:
        cur.execute(
            """
            SELECT id, name, email, role, status, signed_at, token
            FROM submitters
            WHERE submission_id = ?
            ORDER BY sign_order ASC, id ASC
            """,
            (row["id"],),
        )
        submitters = [dict(s) for s in cur.fetchall()]
        data.append(normalize_submission(row, submitters, row["template_name"]))

    conn.close()
    return {"data": data, "page": page}


@router.get("/submissions/{submission_id}")
def get_submission(submission_id: int, user_id: str = Depends(get_user_id)):
    conn = get_conn()
    cur = conn.cursor()

    cur.execute(
        """
        SELECT s.id, s.template_id, s.message, s.status, s.created_at, s.updated_at, t.name AS template_name
               ,s.send_email, s.preserve_order
        FROM submissions s
        JOIN templates t ON t.id = s.template_id
        WHERE s.id = ? AND COALESCE(t.owner_id, 'default') = ?
        """,
        (submission_id, user_id),
    )
    row = cur.fetchone()

    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Submission not found")

    cur.execute(
        """
        SELECT id, name, email, role, status, signed_at, token
        FROM submitters
        WHERE submission_id = ?
        ORDER BY sign_order ASC, id ASC
        """,
        (submission_id,),
    )
    submitters = [dict(s) for s in cur.fetchall()]
    conn.close()

    return normalize_submission(row, submitters, row["template_name"])


@router.get("/sign/{token}")
def get_sign_invite(token: str):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT sb.id AS submitter_id, sb.name AS submitter_name, sb.email, sb.role, sb.status AS submitter_status, sb.signed_at, sb.sign_order,
               s.id AS submission_id, s.status AS submission_status, s.message, s.created_at, s.preserve_order,
               t.id AS template_id, t.name AS template_name, t.fields_json
        FROM submitters sb
        JOIN submissions s ON s.id = sb.submission_id
        JOIN templates t ON t.id = s.template_id
        WHERE sb.token = ?
        """,
        (token,),
    )
    row = cur.fetchone()

    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Invalid or expired signing link")

    if bool(row["preserve_order"]) and row["submitter_status"] != "completed":
        cur.execute(
            """
            SELECT COUNT(*) AS pending_before
            FROM submitters
            WHERE submission_id = ?
              AND sign_order < ?
              AND status != 'completed'
            """,
            (row["submission_id"], row["sign_order"]),
        )
        before = cur.fetchone()
        if before and before["pending_before"] > 0:
            conn.close()
            raise HTTPException(status_code=403, detail="This signer is waiting for previous signer to complete")

    conn.close()

    return {
        "token": token,
        "submitter": {
            "id": row["submitter_id"],
            "name": row["submitter_name"],
            "email": row["email"],
            "role": row["role"],
            "status": row["submitter_status"],
            "signed_at": row["signed_at"],
        },
        "submission": {
            "id": row["submission_id"],
            "status": row["submission_status"],
            "message": row["message"],
            "created_at": row["created_at"],
            "preserve_order": bool(row["preserve_order"]),
        },
        "template": {
            "id": row["template_id"],
            "name": row["template_name"],
            "download_url": f"/api/signing/templates/{row['template_id']}/download?token={token}",
            "fields": parse_fields_json(row["fields_json"]),
        },
    }


@router.post("/sign/{token}/complete")
def complete_signing(token: str, payload: Optional[SignerCompletePayload] = None):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "SELECT id, submission_id, status FROM submitters WHERE token = ?",
        (token,),
    )
    signer = cur.fetchone()
    if not signer:
        conn.close()
        raise HTTPException(status_code=404, detail="Invalid or expired signing link")

    if signer["status"] == "completed":
        submission_status = refresh_submission_status(conn, signer["submission_id"])
        conn.close()
        return {"ok": True, "status": "completed", "submission_status": submission_status}

    now = utc_now()
    cur.execute(
        """
        UPDATE submitters
        SET status = 'completed', signed_at = ?
        WHERE id = ?
        """,
        (now, signer["id"]),
    )
    submission_status = refresh_submission_status(conn, signer["submission_id"])
    next_invite: Optional[dict] = None
    cur.execute(
        """
        SELECT s.preserve_order, s.send_email, s.message, t.name AS template_name
        FROM submissions s
        JOIN templates t ON t.id = s.template_id
        WHERE s.id = ?
        """,
        (signer["submission_id"],),
    )
    submission_meta = cur.fetchone()
    if submission_meta and bool(submission_meta["preserve_order"]) and bool(submission_meta["send_email"]):
        next_invite = dispatch_next_ordered_invite(
            conn=conn,
            submission_id=signer["submission_id"],
            template_name=submission_meta["template_name"],
            message=submission_meta["message"],
        )
    conn.close()

    return {
        "ok": True,
        "status": "completed",
        "signed_at": now,
        "submission_status": submission_status,
        "next_invite": next_invite,
    }


@router.patch("/submissions/{submission_id}/status")
def update_submission_status(submission_id: int, payload: SubmissionStatusUpdate, user_id: str = Depends(get_user_id)):
    status = payload.status.strip().lower()
    if status not in ALLOWED_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Allowed: {', '.join(sorted(ALLOWED_STATUSES))}")

    conn = get_conn()
    cur = conn.cursor()

    cur.execute(
        """
        SELECT s.id
        FROM submissions s
        JOIN templates t ON t.id = s.template_id
        WHERE s.id = ? AND COALESCE(t.owner_id, 'default') = ?
        """,
        (submission_id, user_id),
    )
    if not cur.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Submission not found")

    now = utc_now()
    cur.execute(
        "UPDATE submissions SET status = ?, updated_at = ? WHERE id = ?",
        (status, now, submission_id),
    )

    if status == "completed":
        cur.execute(
            """
            UPDATE submitters
            SET status = 'completed', signed_at = COALESCE(signed_at, ?)
            WHERE submission_id = ?
            """,
            (now, submission_id),
        )
    elif status in {"declined", "expired", "archived"}:
        cur.execute(
            """
            UPDATE submitters
            SET status = CASE WHEN status = 'completed' THEN status ELSE ? END
            WHERE submission_id = ?
            """,
            (status, submission_id),
        )

    conn.commit()
    conn.close()

    return {"ok": True, "status": status, "updated_at": now}


@router.post("/submissions/{submission_id}/archive")
def archive_submission(submission_id: int, user_id: str = Depends(get_user_id)):
    return update_submission_status(submission_id, SubmissionStatusUpdate(status="archived"), user_id)
