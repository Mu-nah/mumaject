from __future__ import annotations

import base64
import io
import json
import os
from fastapi import APIRouter, File, Form, Header, HTTPException, Request, UploadFile
from pydantic import BaseModel
from typing import Optional

router = APIRouter()

ALLOWED_DOC_TYPES = {"application/pdf", "application/msword",
                     "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                     "text/plain"}

# ── helpers ────────────────────────────────────────────────────────────────────

def _to_openai_msg(msg: dict) -> dict:
    """Convert Anthropic-style message to OpenAI chat format (handles images)."""
    content = msg.get("content")
    if isinstance(content, list):
        parts = []
        for block in content:
            if block.get("type") == "image":
                src = block["source"]
                parts.append({"type": "image_url",
                               "image_url": {"url": f"data:{src['media_type']};base64,{src['data']}"}})
            elif block.get("type") == "text":
                parts.append({"type": "text", "text": block["text"]})
        return {"role": msg["role"], "content": parts}
    return {"role": msg["role"], "content": content}


def _call_llm(messages: list, system: str | None = None, max_tokens: int = 1024) -> str:
    """Call Anthropic claude-haiku; fall back to OpenAI gpt-4o-mini on any error."""
    anthropic_key = (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    openai_key    = (os.getenv("OPENAI_API_KEY")    or "").strip()

    if not anthropic_key and not openai_key:
        raise HTTPException(503, detail="No AI provider — add ANTHROPIC_API_KEY or OPENAI_API_KEY to backend/.env")

    # ── Try Anthropic first ──────────────────────────────────────────────────
    if anthropic_key:
        try:
            import anthropic as _anthropic
            kw = dict(model="claude-haiku-4-5-20251001", max_tokens=max_tokens, messages=messages)
            if system:
                kw["system"] = system
            return _anthropic.Anthropic(api_key=anthropic_key).messages.create(**kw).content[0].text
        except Exception as exc:
            if not openai_key:
                raise HTTPException(500, detail=str(exc))
            # Fall through to OpenAI

    # ── OpenAI fallback ──────────────────────────────────────────────────────
    try:
        import openai as _openai
        oai_msgs = ([{"role": "system", "content": system}] if system else []) + \
                   [_to_openai_msg(m) for m in messages]
        resp = _openai.OpenAI(api_key=openai_key).chat.completions.create(
            model="gpt-4o-mini", max_tokens=max_tokens, messages=oai_msgs,
        )
        return resp.choices[0].message.content
    except Exception as exc:
        raise HTTPException(500, detail=str(exc))


def extract_json(text: str) -> dict:
    text = text.strip()

    # 1. Direct parse (model returned clean JSON)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    # 2. Strip markdown code fences  ```json … ```  or  ``` … ```
    import re as _re
    fence = _re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if fence:
        try:
            return json.loads(fence.group(1).strip())
        except json.JSONDecodeError:
            pass

    # 3. Extract the outermost { … } block (handles leading/trailing prose)
    start = text.find("{")
    end   = text.rfind("}") + 1
    if start != -1 and end > start:
        return json.loads(text[start:end])

    raise json.JSONDecodeError("No valid JSON found in model response", text, 0)


# ── models ─────────────────────────────────────────────────────────────────────

class ChatMessage(BaseModel):
    role: str
    content: str

class ChatPayload(BaseModel):
    document_text: str
    question: str
    history: list[ChatMessage] = []

class ContractPayload(BaseModel):
    document_text: str
    filename: str = ""

class WriteAssistPayload(BaseModel):
    text: str
    action: str   # improve | formal | casual | shorten | expand | fix_grammar | translate
    language: str = "English"

class SummarizePayload(BaseModel):
    transcript: str
    title: str = ""

class CheckoutPayload(BaseModel):
    user_email: str
    user_id: str
    plan: str = "pro"


# ── AI: document chat ──────────────────────────────────────────────────────────

@router.post("/chat")
async def document_chat(payload: ChatPayload):
    system = f"""You are a document assistant. Answer questions strictly based on the document provided.
If the answer is not in the document, say so clearly. Be concise and precise.
Write in plain prose only. No markdown, no headers (#), no bold (**), no bullet dashes (-), no symbols.

DOCUMENT:
{payload.document_text[:12000]}"""

    messages = [{"role": m.role, "content": m.content} for m in payload.history[-10:]]
    messages.append({"role": "user", "content": payload.question})
    return {"answer": _call_llm(messages, system=system, max_tokens=1024)}


# ── AI: contract review ────────────────────────────────────────────────────────

@router.post("/contract-review")
async def contract_review(payload: ContractPayload):
    if len(payload.document_text.strip()) < 50:
        raise HTTPException(status_code=400, detail="Document text too short")

    prompt = f"""You are a contract lawyer assistant. Analyze this contract and return a JSON risk report.
All text fields must be plain prose — no markdown, no headers, no bold (**), no bullet dashes (-), no symbols.

Contract{f' ({payload.filename})' if payload.filename else ''}:
{payload.document_text[:12000]}

Return ONLY valid JSON:
{{
  "risk_level": "low|medium|high",
  "overall_score": 0-100,
  "summary": "2-3 sentence plain prose overview",
  "clauses": [
    {{"title": "clause name", "status": "ok|warning|risk", "excerpt": "relevant text...", "note": "plain English explanation, no markdown"}}
  ],
  "missing_clauses": ["clause that should be present but isn't"],
  "recommendations": ["specific actionable recommendation in plain prose"]
}}

Include all major clauses found. Flag missing standard clauses. Be specific. No markdown in any field."""

    try:
        return extract_json(_call_llm([{"role": "user", "content": prompt}], max_tokens=4096))
    except json.JSONDecodeError:
        raise HTTPException(status_code=500, detail="AI returned malformed response")


# ── AI: invoice extractor (text or image) ─────────────────────────────────────

@router.post("/extract-invoice")
async def extract_invoice(
    document_text: str = Form(default=""),
    file: Optional[UploadFile] = File(default=None),
):
    messages = []

    if file and file.content_type and file.content_type.startswith("image/"):
        raw     = await file.read()
        b64     = base64.standard_b64encode(raw).decode()
        media   = file.content_type
        messages = [{
            "role": "user",
            "content": [
                {"type": "image", "source": {"type": "base64", "media_type": media, "data": b64}},
                {"type": "text", "text": "Extract all invoice data from this image. Return ONLY valid JSON as specified."},
            ],
        }]
    elif document_text.strip():
        messages = [{"role": "user", "content": f"Extract invoice data from this text:\n\n{document_text[:8000]}\n\nReturn ONLY valid JSON as specified."}]
    else:
        raise HTTPException(status_code=400, detail="Provide document text or an image file")

    schema = """{
  "vendor": "company name",
  "invoice_number": "INV-001",
  "date": "YYYY-MM-DD",
  "due_date": "YYYY-MM-DD or null",
  "bill_to": "recipient name/company",
  "currency": "USD",
  "subtotal": 0.00,
  "tax": 0.00,
  "discount": 0.00,
  "total": 0.00,
  "payment_terms": "Net 30 or null",
  "line_items": [
    {"description": "item", "quantity": 1, "unit_price": 0.00, "amount": 0.00}
  ],
  "notes": "any additional notes or null"
}"""

    system = f"You extract structured invoice data and return ONLY valid JSON matching this schema:\n{schema}\nUse null for missing fields."

    def _to_float(v: object) -> float:
        try:
            return float(str(v).replace(",", "").replace("$", "").strip() or 0)
        except (ValueError, TypeError):
            return 0.0

    try:
        result = extract_json(_call_llm(messages, system=system, max_tokens=1500))
        for field in ("subtotal", "tax", "discount", "total"):
            if result.get(field) is not None:
                result[field] = _to_float(result[field])
        for item in result.get("line_items") or []:
            for f in ("quantity", "unit_price", "amount"):
                if item.get(f) is not None:
                    item[f] = _to_float(item[f])
        return result
    except json.JSONDecodeError:
        raise HTTPException(status_code=500, detail="AI returned malformed response")


# ── AI: writing assistant ──────────────────────────────────────────────────────

ACTION_PROMPTS = {
    "improve":      "Improve the writing quality, clarity, and flow while preserving the meaning and length.",
    "formal":       "Rewrite in a formal, professional tone suitable for business correspondence.",
    "casual":       "Rewrite in a friendly, conversational tone while keeping the core message.",
    "shorten":      "Make this significantly shorter — keep only the most essential information.",
    "expand":       "Expand this with more detail, examples, and context. Make it more comprehensive.",
    "fix_grammar":  "Fix all grammar, spelling, punctuation, and style errors. Keep the same meaning and tone.",
    "translate":    "Translate the text to {language}. Preserve formatting and tone.",
}

@router.post("/write-assist")
async def write_assist(payload: WriteAssistPayload):
    if not payload.text.strip():
        raise HTTPException(status_code=400, detail="No text provided")

    if payload.action not in ACTION_PROMPTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown action '{payload.action}'. Valid: {', '.join(sorted(ACTION_PROMPTS))}",
        )

    instruction = ACTION_PROMPTS[payload.action]
    instruction = instruction.replace("{language}", payload.language)

    prompt = f"""{instruction}

Return ONLY the rewritten text — no explanations, no labels, no quotes, no markdown symbols.
Do not use #, ##, **, *, or leading dashes. Plain prose only.

TEXT:
{payload.text[:8000]}"""

    return {"result": _call_llm([{"role": "user", "content": prompt}], max_tokens=2048).strip()}


# ── AI: meeting summarize ──────────────────────────────────────────────────────

@router.post("/summarize")
async def summarize_transcript(payload: SummarizePayload):
    if len(payload.transcript.strip()) < 20:
        raise HTTPException(status_code=400, detail="Transcript too short to summarize")

    prompt = f"""You are a meeting assistant. Analyze this transcript and return a JSON object.
Use plain prose only — no markdown, no headers, no bold, no bullet dashes in any text fields.

Meeting: {payload.title or 'Untitled'}

Transcript:
{payload.transcript[:8000]}

Return only valid JSON:
{{
  "summary": "2-3 sentence overview in plain prose",
  "action_items": ["task 1", "task 2"],
  "topics": ["topic 1", "topic 2"]
}}"""

    try:
        result = extract_json(_call_llm([{"role": "user", "content": prompt}], max_tokens=1024))
        return {
            "summary":      result.get("summary", ""),
            "action_items": result.get("action_items", [])[:8],
            "topics":       result.get("topics", [])[:5],
        }
    except json.JSONDecodeError:
        raise HTTPException(status_code=500, detail="AI returned malformed response")


# ── AI: audio transcription (Whisper) ─────────────────────────────────────────

@router.post("/transcribe")
async def transcribe_audio(file: UploadFile = File(...)):
    openai_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if not openai_key:
        raise HTTPException(503, detail="Transcription requires OPENAI_API_KEY in backend/.env")
    try:
        import openai as _openai
        raw = await file.read()
        fname = file.filename or "recording.webm"
        audio_file = io.BytesIO(raw)
        audio_file.name = fname
        client = _openai.OpenAI(api_key=openai_key)
        result = client.audio.transcriptions.create(
            model="whisper-1",
            file=(fname, audio_file, file.content_type or "audio/webm"),
            response_format="text",
        )
        return {"transcript": result.strip() if isinstance(result, str) else result}
    except Exception as exc:
        raise HTTPException(500, detail=str(exc))


# ── Stripe ─────────────────────────────────────────────────────────────────────

@router.post("/stripe/checkout")
async def create_checkout(payload: CheckoutPayload):
    secret_key   = (os.getenv("STRIPE_SECRET_KEY")    or "").strip()
    pro_price    = (os.getenv("STRIPE_PRO_PRICE_ID")  or "").strip()
    biz_price    = (os.getenv("STRIPE_BIZ_PRICE_ID")  or "").strip()
    frontend_url = (os.getenv("FRONTEND_URL") or "http://localhost:5173").rstrip("/")

    if not secret_key:
        raise HTTPException(status_code=503, detail="Stripe not configured — add STRIPE_SECRET_KEY to backend/.env")

    price_id = biz_price if payload.plan == "business" else pro_price
    if not price_id:
        raise HTTPException(status_code=503, detail=f"STRIPE_{payload.plan.upper()}_PRICE_ID not set in backend/.env")

    try:
        import stripe
        stripe.api_key = secret_key
        session = stripe.checkout.Session.create(
            customer_email=payload.user_email,
            client_reference_id=payload.user_id,
            payment_method_types=["card"],
            mode="subscription",
            line_items=[{"price": price_id, "quantity": 1}],
            success_url=f"{frontend_url}/?upgraded=1",
            cancel_url=f"{frontend_url}/?tab=pricing",
        )
        return {"url": session.url}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/stripe/webhook")
async def stripe_webhook(request: Request):
    secret_key     = (os.getenv("STRIPE_SECRET_KEY")     or "").strip()
    webhook_secret = (os.getenv("STRIPE_WEBHOOK_SECRET") or "").strip()
    if not secret_key:
        raise HTTPException(status_code=503, detail="Stripe not configured")

    body       = await request.body()
    sig_header = request.headers.get("stripe-signature", "")
    try:
        import stripe
        stripe.api_key = secret_key
        event = (stripe.Webhook.construct_event(body, sig_header, webhook_secret)
                 if webhook_secret else json.loads(body))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid webhook payload")

    return {"received": True}
