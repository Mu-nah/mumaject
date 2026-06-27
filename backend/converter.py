from fastapi import APIRouter, UploadFile, File, HTTPException, Form
from fastapi.responses import StreamingResponse
from typing import List
import io
import os
import zipfile
import tempfile
import subprocess
from pathlib import Path
from textwrap import wrap
import json
from typing import Optional
from urllib.parse import urlparse
import re
import httpx
import shutil

router = APIRouter()


# ─── Shared helpers ───────────────────────────────────────────────────────────

def _find_libreoffice() -> Optional[str]:
    for cmd in ("libreoffice", "soffice"):
        if shutil.which(cmd):
            return cmd
    for path in [
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
        "/Applications/LibreOffice.app/Contents/MacOS/soffice",
    ]:
        if os.path.exists(path):
            return path
    return None


def _image_media_type(data: bytes) -> str:
    if data[:4] == b"\x89PNG":
        return "image/png"
    if data[:2] == b"\xff\xd8":
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    return "image/png"


def _ocr_image_via_ai(content: bytes) -> str:
    import base64
    anthropic_key = (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    openai_key    = (os.getenv("OPENAI_API_KEY") or "").strip()
    b64           = base64.standard_b64encode(content).decode()
    media         = _image_media_type(content)

    if anthropic_key:
        try:
            import anthropic as _anthropic
            resp = _anthropic.Anthropic(api_key=anthropic_key).messages.create(
                model="claude-haiku-4-5-20251001",
                max_tokens=2048,
                messages=[{"role": "user", "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": media, "data": b64}},
                    {"type": "text",  "text": "Extract all text from this image. Return only the extracted text, nothing else."},
                ]}],
            )
            return resp.content[0].text.strip()
        except Exception:
            pass

    if openai_key:
        try:
            import openai as _openai
            resp = _openai.OpenAI(api_key=openai_key).chat.completions.create(
                model="gpt-4o-mini",
                max_tokens=2048,
                messages=[{"role": "user", "content": [
                    {"type": "image_url", "image_url": {"url": f"data:{media};base64,{b64}"}},
                    {"type": "text",      "text": "Extract all text from this image. Return only the extracted text, nothing else."},
                ]}],
            )
            return resp.choices[0].message.content.strip()
        except Exception:
            pass

    raise HTTPException(
        status_code=500,
        detail="OCR requires Tesseract (not installed). Add ANTHROPIC_API_KEY or OPENAI_API_KEY to backend/.env for AI-based OCR fallback.",
    )


def _docx_to_pdf_python(content: bytes) -> bytes:
    from docx import Document as _Doc
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas as _canvas

    doc   = _Doc(io.BytesIO(content))
    lines = [p.text or "" for p in doc.paragraphs]
    buf   = io.BytesIO()
    width, height = A4
    left, top, lh, maxw = 50, height - 50, 14, 90
    pdf = _canvas.Canvas(buf, pagesize=A4)
    y   = top
    pdf.setFont("Helvetica", 11)
    for raw in lines:
        for chunk in (wrap(raw, width=maxw) if raw.strip() else [""]):
            if y < 50:
                pdf.showPage()
                pdf.setFont("Helvetica", 11)
                y = top
            pdf.drawString(left, y, chunk)
            y -= lh
    pdf.save()
    buf.seek(0)
    return buf.read()


def _xlsx_to_pdf_python(content: bytes) -> bytes:
    import openpyxl
    from reportlab.lib.pagesizes import landscape, A4
    from reportlab.pdfgen import canvas as _canvas

    wb  = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    buf = io.BytesIO()
    lw, lh = landscape(A4)
    pdf = _canvas.Canvas(buf, pagesize=landscape(A4))

    for sheet_name in wb.sheetnames:
        ws       = wb[sheet_name]
        max_col  = ws.max_column or 1
        col_w    = min((lw - 80) / max(max_col, 1), 120)
        y        = lh - 40
        pdf.setFont("Helvetica-Bold", 11)
        pdf.drawString(40, y, sheet_name)
        pdf.setFont("Helvetica", 7)
        y -= 16
        for row_idx, row in enumerate(ws.iter_rows(values_only=True)):
            if y < 40:
                pdf.showPage()
                pdf.setFont("Helvetica", 7)
                y = lh - 40
            x = 40
            for cell in row:
                text = str(cell)[:18] if cell is not None else ""
                pdf.drawString(x, y, text)
                x += col_w
                if x > lw - 40:
                    break
            y -= 12
            if row_idx >= 500:
                break
        pdf.showPage()

    pdf.save()
    buf.seek(0)
    return buf.read()


# ─── Word → PDF ───────────────────────────────────────────────────────────────

@router.post("/docx-to-pdf")
async def docx_to_pdf(file: UploadFile = File(...)):
    content  = await file.read()
    stem     = Path(file.filename or "document").stem
    out_name = stem + ".pdf"

    lo = _find_libreoffice()
    if lo:
        try:
            with tempfile.TemporaryDirectory() as tmpdir:
                in_path  = os.path.join(tmpdir, file.filename or "input.docx")
                out_path = os.path.join(tmpdir, stem + ".pdf")
                with open(in_path, "wb") as f:
                    f.write(content)
                res = subprocess.run(
                    [lo, "--headless", "--convert-to", "pdf", "--outdir", tmpdir, in_path],
                    capture_output=True, text=True, timeout=30,
                )
                if res.returncode == 0 and os.path.exists(out_path):
                    pdf_bytes = open(out_path, "rb").read()
                    return StreamingResponse(
                        io.BytesIO(pdf_bytes), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
                    )
        except Exception:
            pass

    try:
        pdf_bytes = _docx_to_pdf_python(content)
        return StreamingResponse(
            io.BytesIO(pdf_bytes), media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Conversion failed: {e}")


# ─── Excel → PDF ──────────────────────────────────────────────────────────────

@router.post("/xlsx-to-pdf")
async def xlsx_to_pdf(file: UploadFile = File(...)):
    content  = await file.read()
    stem     = Path(file.filename or "spreadsheet").stem
    out_name = stem + ".pdf"

    lo = _find_libreoffice()
    if lo:
        try:
            with tempfile.TemporaryDirectory() as tmpdir:
                in_path  = os.path.join(tmpdir, file.filename or "input.xlsx")
                out_path = os.path.join(tmpdir, stem + ".pdf")
                with open(in_path, "wb") as f:
                    f.write(content)
                res = subprocess.run(
                    [lo, "--headless", "--convert-to", "pdf", "--outdir", tmpdir, in_path],
                    capture_output=True, text=True, timeout=30,
                )
                if res.returncode == 0 and os.path.exists(out_path):
                    pdf_bytes = open(out_path, "rb").read()
                    return StreamingResponse(
                        io.BytesIO(pdf_bytes), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
                    )
        except Exception:
            pass

    try:
        pdf_bytes = _xlsx_to_pdf_python(content)
        return StreamingResponse(
            io.BytesIO(pdf_bytes), media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Conversion failed: {e}")


# ─── Images → PDF ─────────────────────────────────────────────────────────────

@router.post("/images-to-pdf")
async def images_to_pdf(files: List[UploadFile] = File(...)):
    try:
        from PIL import Image

        images = []
        for f in files:
            content = await f.read()
            img = Image.open(io.BytesIO(content)).convert("RGB")
            images.append(img)

        if not images:
            raise HTTPException(status_code=400, detail="No valid images provided.")

        pdf_buffer = io.BytesIO()
        images[0].save(pdf_buffer, format="PDF", save_all=True, append_images=images[1:])
        pdf_buffer.seek(0)

        return StreamingResponse(
            pdf_buffer,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="images_combined.pdf"'}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── PDF → Word ───────────────────────────────────────────────────────────────

@router.post("/pdf-to-docx")
async def pdf_to_docx(file: UploadFile = File(...)):
    try:
        from pdf2docx import Converter
        import tempfile

        content = await file.read()
        with tempfile.TemporaryDirectory() as tmpdir:
            input_path = os.path.join(tmpdir, "input.pdf")
            output_path = os.path.join(tmpdir, "output.docx")

            with open(input_path, "wb") as f:
                f.write(content)

            cv = Converter(input_path)
            cv.convert(output_path, start=0, end=None)
            cv.close()

            with open(output_path, "rb") as f:
                docx_bytes = f.read()

        filename = file.filename.rsplit(".", 1)[0] + ".docx"
        return StreamingResponse(
            io.BytesIO(docx_bytes),
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── PDF → Excel ──────────────────────────────────────────────────────────────

@router.post("/pdf-to-xlsx")
async def pdf_to_xlsx(file: UploadFile = File(...)):
    try:
        import tabula
        import tempfile
        import pandas as pd

        content = await file.read()
        with tempfile.TemporaryDirectory() as tmpdir:
            input_path = os.path.join(tmpdir, "input.pdf")
            output_path = os.path.join(tmpdir, "output.xlsx")

            with open(input_path, "wb") as f:
                f.write(content)

            dfs = tabula.read_pdf(input_path, pages="all", multiple_tables=True)

            if not dfs:
                raise HTTPException(status_code=400, detail="No tables found in PDF.")

            with pd.ExcelWriter(output_path, engine="openpyxl") as writer:
                for i, df in enumerate(dfs):
                    df.to_excel(writer, sheet_name=f"Sheet{i+1}", index=False)

            with open(output_path, "rb") as f:
                xlsx_bytes = f.read()

        filename = file.filename.rsplit(".", 1)[0] + ".xlsx"
        return StreamingResponse(
            io.BytesIO(xlsx_bytes),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── Merge PDFs ───────────────────────────────────────────────────────────────

@router.post("/merge-pdfs")
async def merge_pdfs(files: List[UploadFile] = File(...)):
    try:
        from pypdf import PdfWriter

        writer = PdfWriter()
        for f in files:
            content = await f.read()
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(content))
            for page in reader.pages:
                writer.add_page(page)

        output = io.BytesIO()
        writer.write(output)
        output.seek(0)

        return StreamingResponse(
            output,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="merged.pdf"'}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── Images → GIF ─────────────────────────────────────────────────────────────

def _extract_text_from_image_bytes(content: bytes) -> str:
    try:
        from PIL import Image
        import pytesseract
        image = Image.open(io.BytesIO(content)).convert("RGB")
        return (pytesseract.image_to_string(image) or "").strip()
    except Exception as exc:
        if "tesseract" in str(exc).lower():
            return _ocr_image_via_ai(content)
        raise HTTPException(status_code=500, detail=f"Image OCR failed: {exc}")


def _extract_text_from_docx_bytes(content: bytes) -> str:
    with tempfile.NamedTemporaryFile(delete=False, suffix=".docx") as tmp:
        tmp.write(content)
        tmp_path = tmp.name
    try:
        return _extract_text_from_docx_path(tmp_path)
    finally:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)


def _extract_text_from_video_bytes(content: bytes) -> str:
    try:
        import pytesseract  # noqa: F401
    except ImportError:
        raise HTTPException(status_code=500, detail="OCR dependencies missing. Install pytesseract and Tesseract OCR engine.")

    with tempfile.TemporaryDirectory() as tmpdir:
        video_path = os.path.join(tmpdir, "input-video.mp4")
        frames_pattern = os.path.join(tmpdir, "frame-%03d.png")
        with open(video_path, "wb") as f:
            f.write(content)

        result = subprocess.run(
            ["ffmpeg", "-y", "-i", video_path, "-vf", "fps=1/2", "-frames:v", "20", frames_pattern],
            capture_output=True,
            text=True,
            timeout=60,
        )
        if result.returncode != 0:
            raise HTTPException(status_code=500, detail="Video OCR failed. Ensure ffmpeg is installed on server.")

        frame_files = sorted(Path(tmpdir).glob("frame-*.png"))
        if not frame_files:
            return ""

        texts: list[str] = []
        for frame in frame_files:
            extracted = _extract_text_from_image_bytes(frame.read_bytes())
            if extracted:
                texts.append(extracted)
        return "\n".join(texts).strip()


def _extract_text_from_html(content: bytes) -> str:
    raw = content.decode("utf-8", errors="ignore")
    without_script = re.sub(r"<script[\s\S]*?</script>|<style[\s\S]*?</style>", " ", raw, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", without_script)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _extract_text_for_source(filename: str, content: bytes, content_type: str = "") -> str:
    ext = Path(filename or "").suffix.lower()
    ct = (content_type or "").lower()

    if ext in {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff"} or ct.startswith("image/"):
        return _extract_text_from_image_bytes(content)
    if ext == ".pdf" or "application/pdf" in ct:
        return _extract_text_from_pdf(content)
    if ext == ".docx" or "application/vnd.openxmlformats-officedocument.wordprocessingml.document" in ct:
        return _extract_text_from_docx_bytes(content)
    if ext == ".txt" or ct.startswith("text/plain"):
        return content.decode("utf-8", errors="ignore").strip()
    if ext in {".html", ".htm"} or "text/html" in ct:
        return _extract_text_from_html(content)
    if ext in {".mp4", ".mov", ".avi", ".mkv", ".webm"} or ct.startswith("video/"):
        return _extract_text_from_video_bytes(content)
    return content.decode("utf-8", errors="ignore").strip()


@router.post("/any-to-ocr")
async def any_to_ocr(
    files: Optional[List[UploadFile]] = File(default=None),
    source_url: Optional[str] = Form(default=None),
    output_format: str = Form(default="txt"),
):
    if not files and not (source_url or "").strip():
        raise HTTPException(status_code=400, detail="Provide at least one file or a URL.")

    chunks: list[str] = []

    for index, f in enumerate(files or [], start=1):
        try:
            content = await f.read()
            extracted = _extract_text_for_source(f.filename or f"file-{index}", content, f.content_type or "")
            label = f.filename or f"file-{index}"
            chunks.append(f"=== {label} ===\n{(extracted or '').strip()}")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Failed OCR on file {f.filename or index}: {exc}")

    if (source_url or "").strip():
        url = source_url.strip()
        try:
            response = httpx.get(url, timeout=30.0, follow_redirects=True)
            response.raise_for_status()
        except Exception:
            raise HTTPException(status_code=400, detail="Could not fetch URL for OCR.")

        parsed = urlparse(url)
        name_from_url = Path(parsed.path).name or "url-content"
        extracted = _extract_text_for_source(name_from_url, response.content, response.headers.get("content-type", ""))
        chunks.append(f"=== {url} ===\n{(extracted or '').strip()}")

    output_text = "\n\n".join(part for part in chunks if part.strip()).strip()
    if not output_text:
        raise HTTPException(status_code=400, detail="No text could be extracted from the provided input.")

    normalized = (output_format or "json").strip().lower()
    if normalized == "json":
        return {"text": output_text}

    if normalized == "txt":
        return StreamingResponse(
            io.BytesIO(output_text.encode("utf-8")),
            media_type="text/plain; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="ocr-output.txt"'},
        )

    if normalized == "pdf":
        try:
            from reportlab.lib.pagesizes import A4
            from reportlab.pdfgen import canvas
        except ImportError:
            raise HTTPException(status_code=500, detail="PDF renderer dependency missing on server")

        buffer = io.BytesIO()
        pdf = canvas.Canvas(buffer, pagesize=A4)
        width, height = A4
        left = 40
        top = height - 40
        line_height = 14
        max_chars = 95
        y = top
        pdf.setFont("Helvetica", 11)

        for raw_line in output_text.splitlines() or [""]:
            line_chunks = wrap(raw_line, width=max_chars) if raw_line else [""]
            for chunk in line_chunks:
                if y < 40:
                    pdf.showPage()
                    pdf.setFont("Helvetica", 11)
                    y = top
                pdf.drawString(left, y, chunk)
                y -= line_height

        pdf.save()
        buffer.seek(0)
        return StreamingResponse(
            buffer,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="ocr-output.pdf"'},
        )

    raise HTTPException(status_code=400, detail="output_format must be json, txt, or pdf")


def _safe_stem(filename: str, fallback: str = "edited-document") -> str:
    stem = Path(filename or "").stem.strip()
    safe = "".join(ch for ch in stem if ch.isalnum() or ch in {"-", "_", " "}).strip()
    return safe or fallback


def _hex_to_rgb(value: str, fallback: tuple[float, float, float] = (0, 0, 0)) -> tuple[float, float, float]:
    raw = (value or "").strip().lstrip("#")
    if len(raw) == 3:
        raw = "".join(ch * 2 for ch in raw)
    if len(raw) != 6:
        return fallback
    try:
        r = int(raw[0:2], 16) / 255
        g = int(raw[2:4], 16) / 255
        b = int(raw[4:6], 16) / 255
        return (r, g, b)
    except ValueError:
        return fallback


def _coerce_bool(value: object) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "on", "bold", "italic"}
    return False


def _resolve_pdf_font(font_family: object, bold: object, italic: object, font_style: object = None, font_weight: object = None) -> str:
    family_raw = str(font_family or "").strip().lower()
    if "times" in family_raw:
        family = "Times-Roman"
    elif "courier" in family_raw or "mono" in family_raw:
        family = "Courier"
    else:
        family = "Helvetica"

    is_bold = _coerce_bool(bold) or (str(font_weight or "").strip().lower() in {"600", "700", "800", "900", "bold"})
    is_italic = _coerce_bool(italic) or str(font_style or "").strip().lower() in {"italic", "oblique"}

    if family == "Times-Roman":
        if is_bold and is_italic:
            return "Times-BoldItalic"
        if is_bold:
            return "Times-Bold"
        if is_italic:
            return "Times-Italic"
        return "Times-Roman"

    if family == "Courier":
        if is_bold and is_italic:
            return "Courier-BoldOblique"
        if is_bold:
            return "Courier-Bold"
        if is_italic:
            return "Courier-Oblique"
        return "Courier"

    if is_bold and is_italic:
        return "Helvetica-BoldOblique"
    if is_bold:
        return "Helvetica-Bold"
    if is_italic:
        return "Helvetica-Oblique"
    return "Helvetica"


def _extract_text_from_pdf(content: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(content))
    parts: list[str] = []
    for index, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            parts.append(f"[Page {index}]\n{text}")
    return "\n\n".join(parts).strip()


def _extract_text_from_docx_path(path: str) -> str:
    from docx import Document

    doc = Document(path)
    lines = [p.text.strip() for p in doc.paragraphs if p.text and p.text.strip()]
    return "\n".join(lines).strip()


@router.post("/editor/extract")
async def extract_document_text(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status_code=400, detail="File is required")

    content = await file.read()
    extension = Path(file.filename).suffix.lower()

    try:
        if extension == ".pdf":
            text = _extract_text_from_pdf(content)
        elif extension == ".docx":
            with tempfile.NamedTemporaryFile(delete=False, suffix=".docx") as tmp:
                tmp.write(content)
                tmp_path = tmp.name
            try:
                text = _extract_text_from_docx_path(tmp_path)
            finally:
                if os.path.exists(tmp_path):
                    os.unlink(tmp_path)
        elif extension == ".doc":
            with tempfile.TemporaryDirectory() as tmpdir:
                input_path = os.path.join(tmpdir, file.filename)
                with open(input_path, "wb") as f:
                    f.write(content)
                result = subprocess.run(
                    ["libreoffice", "--headless", "--convert-to", "docx", "--outdir", tmpdir, input_path],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                if result.returncode != 0:
                    raise HTTPException(status_code=400, detail="Could not read .doc file. Convert it to .docx and try again.")
                converted_path = os.path.join(tmpdir, f"{Path(file.filename).stem}.docx")
                if not os.path.exists(converted_path):
                    raise HTTPException(status_code=400, detail="Could not read .doc file. Convert it to .docx and try again.")
                text = _extract_text_from_docx_path(converted_path)
        else:
            raise HTTPException(status_code=400, detail="Only PDF and Word files are supported")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to extract text: {exc}")

    if not text:
        raise HTTPException(status_code=400, detail="No readable text found in this document")

    return {"filename": _safe_stem(file.filename), "source_ext": extension, "text": text}


@router.post("/editor/render")
async def render_edited_document(
    text: str = Form(...),
    filename: str = Form("edited-document"),
    output_format: str = Form("pdf"),
):
    normalized = output_format.strip().lower()
    safe_name = _safe_stem(filename)
    content_text = (text or "").strip()
    if not content_text:
        raise HTTPException(status_code=400, detail="Document text cannot be empty")

    if normalized == "pdf":
        try:
            from reportlab.lib.pagesizes import A4
            from reportlab.pdfgen import canvas
        except ImportError:
            raise HTTPException(status_code=500, detail="PDF renderer dependency missing on server")

        buffer = io.BytesIO()
        pdf = canvas.Canvas(buffer, pagesize=A4)
        width, height = A4
        left = 40
        top = height - 40
        line_height = 14
        max_chars = 95
        y = top
        pdf.setFont("Helvetica", 11)

        for raw_line in content_text.splitlines() or [""]:
            line_chunks = wrap(raw_line, width=max_chars) if raw_line else [""]
            for chunk in line_chunks:
                if y < 40:
                    pdf.showPage()
                    pdf.setFont("Helvetica", 11)
                    y = top
                pdf.drawString(left, y, chunk)
                y -= line_height

        pdf.save()
        buffer.seek(0)
        return StreamingResponse(
            buffer,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.pdf"'},
        )

    if normalized == "docx":
        try:
            from docx import Document
        except ImportError:
            raise HTTPException(status_code=500, detail="DOCX renderer dependency missing on server")

        doc = Document()
        for raw_line in content_text.splitlines():
            doc.add_paragraph(raw_line)
        output = io.BytesIO()
        doc.save(output)
        output.seek(0)
        return StreamingResponse(
            output,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.docx"'},
        )

    raise HTTPException(status_code=400, detail="output_format must be pdf or docx")


@router.post("/editor/annotate-pdf")
async def annotate_pdf_document(
    file: UploadFile = File(...),
    annotations: str = Form("[]"),
    filename: str = Form("edited-document"),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="PDF file is required")

    if Path(file.filename).suffix.lower() != ".pdf":
        raise HTTPException(status_code=400, detail="Only PDF files are supported for direct PDF editing")

    try:
        parsed = json.loads(annotations or "[]")
        if not isinstance(parsed, list):
            raise ValueError("annotations must be a list")
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid annotations payload")

    try:
        from pypdf import PdfReader, PdfWriter
        from reportlab.pdfgen import canvas
        from reportlab.lib.colors import Color
    except ImportError:
        raise HTTPException(status_code=500, detail="PDF annotation dependencies missing on server")

    content = await file.read()
    reader = PdfReader(io.BytesIO(content))
    writer = PdfWriter()

    grouped: dict[int, list[dict]] = {}
    for item in parsed:
        try:
            page_number = int(item.get("page", 1))
        except (TypeError, ValueError):
            continue
        grouped.setdefault(page_number, []).append(item)

    for page_index, page in enumerate(reader.pages, start=1):
        writer.add_page(page)
        items = grouped.get(page_index) or []
        if not items:
            continue

        page_width = float(page.mediabox.width)
        page_height = float(page.mediabox.height)
        if page_width <= 0 or page_height <= 0:
            continue

        overlay_buffer = io.BytesIO()
        overlay_canvas = canvas.Canvas(overlay_buffer, pagesize=(page_width, page_height))

        for item in items:
            shape_type = (item.get("type") or "text").strip().lower()
            try:
                x_pct = float(item.get("x", 10))
                y_pct = float(item.get("y", 10))
                w_pct = max(float(item.get("width", 20)), 1)
                h_pct = max(float(item.get("height", 8)), 1)
            except (TypeError, ValueError):
                continue

            x_pt = page_width * (x_pct / 100)
            width_pt = page_width * (w_pct / 100)
            height_pt = page_height * (h_pct / 100)
            y_pt = page_height - page_height * ((y_pct + h_pct) / 100)

            text_color = Color(*_hex_to_rgb(item.get("color", "#111827"), fallback=(0.07, 0.09, 0.16)))
            fill_color = Color(*_hex_to_rgb(item.get("fillColor", "#22c55e"), fallback=(0.13, 0.77, 0.37)))
            stroke_color = Color(*_hex_to_rgb(item.get("strokeColor", "#166534"), fallback=(0.09, 0.4, 0.2)))
            stroke_width = max(min(float(item.get("strokeWidth", 1.2) or 1.2), 12), 0.5)

            if shape_type == "text":
                font_size = max(float(item.get("fontSize", 14) or 14), 6)
                text_value = (item.get("text") or "Text").strip()
                font_name = _resolve_pdf_font(
                    item.get("fontFamily"),
                    item.get("bold"),
                    item.get("italic"),
                    item.get("fontStyle"),
                    item.get("fontWeight"),
                )
                overlay_canvas.setFillColor(text_color)
                overlay_canvas.setFont(font_name, font_size)
                baseline = y_pt + max((height_pt - font_size) / 2, 0)
                overlay_canvas.drawString(x_pt, baseline, text_value)
            elif shape_type == "rect":
                overlay_canvas.setFillColor(fill_color)
                overlay_canvas.setStrokeColor(stroke_color)
                overlay_canvas.setLineWidth(stroke_width)
                overlay_canvas.rect(x_pt, y_pt, width_pt, height_pt, fill=1, stroke=1)
            elif shape_type == "circle":
                overlay_canvas.setFillColor(fill_color)
                overlay_canvas.setStrokeColor(stroke_color)
                overlay_canvas.setLineWidth(stroke_width)
                overlay_canvas.ellipse(x_pt, y_pt, x_pt + width_pt, y_pt + height_pt, fill=1, stroke=1)

        overlay_canvas.save()
        overlay_buffer.seek(0)
        overlay_pdf = PdfReader(overlay_buffer)
        if overlay_pdf.pages:
            writer.pages[page_index - 1].merge_page(overlay_pdf.pages[0])

    out = io.BytesIO()
    writer.write(out)
    out.seek(0)
    safe_name = _safe_stem(filename)
    return StreamingResponse(
        out,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.pdf"'},
    )
