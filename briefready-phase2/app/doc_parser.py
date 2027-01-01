"""Secure document storage and text extraction for PDF, DOCX, and text files."""
import io
import pathlib
import re
import uuid

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".doc", ".txt", ".md", ".csv", ".png", ".jpg", ".jpeg", ".webp"}
MAX_FILE_BYTES = 15 * 1024 * 1024  # 15 MB

SAFE_MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc": "application/msword",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}

UPLOAD_DIR = pathlib.Path(__file__).resolve().parent.parent / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def sanitize_filename(name: str) -> str:
    base = pathlib.Path(name or "document").name
    clean = re.sub(r"[^A-Za-z0-9._ -]", "_", base).strip()
    clean = clean.lstrip(".")
    return clean[:180] or "document"


def safe_media_type(filename: str) -> str:
    ext = pathlib.Path(filename).suffix.lower()
    return SAFE_MEDIA_TYPES.get(ext, "application/octet-stream")


def _validate_signature(ext: str, data: bytes) -> None:
    if not data:
        raise ValueError("Uploaded file is empty (0 bytes).")
    if ext == ".pdf" and not data.startswith(b"%PDF-"):
        raise ValueError("Invalid PDF file signature.")
    if ext == ".docx" and not data.startswith(b"PK\x03\x04"):
        raise ValueError("Invalid DOCX file signature.")
    if ext == ".png" and not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Invalid PNG image signature.")
    if ext in (".jpg", ".jpeg") and not data.startswith(b"\xff\xd8\xff"):
        raise ValueError("Invalid JPEG image signature.")
    if ext == ".webp" and not (len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"):
        raise ValueError("Invalid WEBP image signature.")


def extract_text_and_summary(filename: str, data: bytes) -> tuple[str, str]:
    ext = pathlib.Path(filename).suffix.lower()
    text = ""
    meta = ""

    if ext == ".pdf":
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            pages = [p.extract_text() or "" for p in reader.pages[:40]]
            text = "\n\n".join(p.strip() for p in pages if p.strip())
            meta = f"PDF document, {len(reader.pages)} page(s)"
        except Exception as exc:
            meta = f"PDF uploaded (text extraction unavailable: {exc.__class__.__name__})"
    elif ext == ".docx":
        try:
            from docx import Document as DocxDocument

            doc = DocxDocument(io.BytesIO(data))
            paras = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
            text = "\n".join(paras)
            meta = f"DOCX document, {len(paras)} paragraph(s)"
        except Exception as exc:
            meta = f"DOCX uploaded (text extraction unavailable: {exc.__class__.__name__})"
    elif ext in (".txt", ".md", ".csv"):
        try:
            text = data.decode("utf-8", errors="replace").strip()
            meta = f"Text file ({ext.lstrip('.').upper()}), {len(text.split())} word(s)"
        except Exception:
            meta = f"Text file ({ext.lstrip('.').upper()})"
    elif ext in (".png", ".jpg", ".jpeg", ".webp"):
        meta = f"Image reference ({ext.lstrip('.').upper()}), {len(data) // 1024 or 1} KB"
    else:
        meta = f"Uploaded file ({ext.lstrip('.').upper() or 'file'}), {len(data) // 1024 or 1} KB"

    clipped = text[:16000]
    if text:
        words = len(text.split())
        snippet = text[:280].replace("\n", " ").strip()
        if len(text) > 280:
            snippet += "…"
        summary = f"{meta} · {words} words extracted. Preview: {snippet}"
    else:
        summary = meta or "File stored securely. No extractable text content."
    return clipped, summary


def save_upload(filename: str, data: bytes) -> tuple[str, str, str, str]:
    """Validate, persist to disk under a UUID key, and extract text.
    Returns (safe_name, storage_key, extracted_text, summary).
    """
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("File exceeds the 15 MB upload limit.")
    safe_name = sanitize_filename(filename)
    ext = pathlib.Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type '{ext or 'none'}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}"
        )
    _validate_signature(ext, data)
    extracted_text, summary = extract_text_and_summary(safe_name, data)
    storage_key = f"{uuid.uuid4().hex}{ext}"
    (UPLOAD_DIR / storage_key).write_bytes(data)
    return safe_name, storage_key, extracted_text, summary


def resolve_upload_path(storage_key: str) -> pathlib.Path | None:
    if not storage_key or "/" in storage_key or "\\" in storage_key or ".." in storage_key:
        return None
    root = UPLOAD_DIR.resolve()
    p = (root / storage_key).resolve()
    if not p.is_relative_to(root) or p.parent != root or not p.is_file():
        return None
    return p
