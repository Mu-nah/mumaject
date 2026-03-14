from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

import converter
import signing

load_dotenv(Path(__file__).resolve().parent / ".env")

app = FastAPI(title="Document Management API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3001", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(signing.router, prefix="/api/signing", tags=["Signing"])
app.include_router(converter.router, prefix="/api/convert", tags=["Converter"])


@app.get("/")
def root():
    return {"status": "ok", "message": "Document Management API running"}


@app.get("/health")
def health():
    return {"status": "healthy"}
