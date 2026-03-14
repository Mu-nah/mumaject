# Document Manager

A full-stack document management app with two main sections:

1. Document Signing (custom-built, no DocuSeal API)
2. Document Converter

## Features

### Document Signing
- Upload PDF templates
- Send documents to one or more signers
- Track submission status (pending, in progress, completed, declined, expired, archived)

### Document Converter
- Word -> PDF
- Excel -> PDF
- Images -> PDF
- PDF -> Word
- PDF -> Excel
- Merge PDFs
- Images -> GIF

## Tech Stack
- Frontend: React + Vite + Tailwind CSS
- Backend: FastAPI + SQLite

## Project Structure
- `frontend/` React app
- `backend/` FastAPI app

## Setup

### Backend
```bash
cd backend
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
# source venv/bin/activate

pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Backend runs on `http://localhost:8000`.

### Frontend
```bash
cd frontend
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`.

## Notes
- Template files and signing data are stored locally in `backend/data/`.
- For Word/Excel to PDF conversion, LibreOffice must be installed and available in PATH.
- Signer invite links are available per signer in the Submissions page (copy link icon).
- Optional SMTP settings for email invites:
  - `SMTP_HOST`
  - `SMTP_PORT` (default `587`)
  - `SMTP_USER`
  - `SMTP_PASSWORD`
  - `SMTP_FROM`
  - `SMTP_USE_TLS` (`true`/`false`)
  - `FRONTEND_URL` (default `http://localhost:5173`, used in invite links)
