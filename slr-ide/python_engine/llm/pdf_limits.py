import hashlib
import math
import os
import sqlite3
from pathlib import Path

try:
    from llm.database import DB_PATH as DEFAULT_DB_PATH
except ImportError:
    from python_engine.llm.database import DB_PATH as DEFAULT_DB_PATH

DEFAULT_PDF_MAX_SIZE_MB = 50.0
DEFAULT_PDF_MAX_PAGES = 1000


def _clamp_float(val, low: float, high: float):
    if val is None or str(val).strip() == "":
        return None
    try:
        n = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(n):
        return None
    return max(low, min(high, n))


def _clamp_int(val, low: int, high: int):
    if val is None or str(val).strip() == "":
        return None
    try:
        n = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(n):
        return None
    return max(low, min(high, int(n)))


def get_effective_pdf_limits(project_id=None, db_path=None) -> dict:
    """Reads global PDF limits from `configs` and optional per-project overrides from `projects`."""
    resolved_db = str(db_path or DEFAULT_DB_PATH)
    global_mb = DEFAULT_PDF_MAX_SIZE_MB
    global_pages = DEFAULT_PDF_MAX_PAGES
    proj_mb = None
    proj_pages = None

    if os.path.exists(resolved_db):
        conn = None
        try:
            conn = sqlite3.connect(resolved_db, timeout=10.0)
            cur = conn.cursor()
            cur.execute(
                "SELECT key, value FROM configs WHERE key IN ('PDF_MAX_SIZE_MB', 'PDF_MAX_PAGES')"
            )
            cfg = {row[0]: row[1] for row in cur.fetchall()}
            parsed_mb = _clamp_float(cfg.get("PDF_MAX_SIZE_MB"), 1.0, 500.0)
            parsed_pages = _clamp_int(cfg.get("PDF_MAX_PAGES"), 1, 5000)
            if parsed_mb is not None:
                global_mb = parsed_mb
            if parsed_pages is not None:
                global_pages = parsed_pages

            if project_id is not None and str(project_id).strip():
                pid = str(project_id).strip()
                try:
                    cur.execute(
                        "SELECT pdf_max_size_mb, pdf_max_pages FROM projects WHERE (id = ? OR CAST(id AS TEXT) = CAST(? AS TEXT))",
                        (pid, pid),
                    )
                    prow = cur.fetchone()
                    if prow:
                        proj_mb = _clamp_float(prow[0], 1.0, 500.0)
                        proj_pages = _clamp_int(prow[1], 1, 5000)
                except sqlite3.OperationalError:
                    pass
        finally:
            if conn is not None:
                conn.close()

    max_size_mb = proj_mb if proj_mb is not None else global_mb
    max_pages = proj_pages if proj_pages is not None else global_pages
    return {
        "max_size_mb": max_size_mb,
        "max_bytes": int(round(max_size_mb * 1024 * 1024)),
        "max_pages": max_pages,
    }


def has_pdf_magic_header(pdf_path: str) -> bool:
    try:
        with open(pdf_path, "rb") as f:
            return f.read(5) == b"%PDF-"
    except OSError:
        return False


def get_pdf_page_count(pdf_path: str):
    try:
        try:
            import pymupdf as fitz  # PyMuPDF >= 1.24 preferred import
        except ImportError:
            import fitz  # PyMuPDF legacy fallback

        with fitz.open(pdf_path) as doc:
            return len(doc)
    except Exception:
        pass

    try:
        from pypdf import PdfReader

        reader = PdfReader(pdf_path)
        return len(reader.pages)
    except Exception:
        return None


def compute_file_sha256(pdf_path: str) -> str:
    h = hashlib.sha256()
    with open(pdf_path, "rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def resolve_pdf_for_llm_send(
    project_id,
    paper_id,
    pdf_path: str,
    db_path=None,
    project_dir=None,
):
    """
    Validates `%PDF-`, page count, and file size before Gemini Files API upload.
    Returns `(True, path_to_upload, None)` or `(False, pdf_path, error_message)`.
    """
    if not pdf_path or not os.path.exists(pdf_path):
        return False, pdf_path, f"PDF file not found at path: {pdf_path}"

    if not has_pdf_magic_header(pdf_path):
        return False, pdf_path, f"File is not a valid PDF (missing %PDF- header): {pdf_path}"

    limits = get_effective_pdf_limits(project_id=project_id, db_path=db_path)
    max_bytes = limits["max_bytes"]
    max_pages = limits["max_pages"]

    page_count = get_pdf_page_count(pdf_path)
    if page_count is not None and page_count > max_pages:
        return (
            False,
            pdf_path,
            f"PDF has {page_count} pages, exceeding the configured limit of {max_pages} pages.",
        )

    size_bytes = os.path.getsize(pdf_path)
    if size_bytes <= max_bytes:
        return True, pdf_path, None

    resolved_db = str(db_path or DEFAULT_DB_PATH)
    base_dir = Path(project_dir) if project_dir else Path(resolved_db).resolve().parent.parent
    derived_root = (base_dir / "pdf_library" / "derived").resolve()

    pid_str = str(project_id).strip() if project_id is not None else ""
    safe_pid = (
        pid_str
        if pid_str and "/" not in pid_str and "\\" not in pid_str and ".." not in pid_str and "\x00" not in pid_str
        else ""
    )

    if (
        safe_pid
        and paper_id is not None
        and str(paper_id).strip()
        and os.path.exists(resolved_db)
    ):
        orig_sha = compute_file_sha256(pdf_path)
        pid = safe_pid
        rec_id = str(paper_id).strip()
        project_derived_root = (derived_root / pid).resolve()
        conn = None
        try:
            conn = sqlite3.connect(resolved_db, timeout=10.0)
            cur = conn.cursor()
            cur.execute(
                """
                SELECT derived_rel_path, derived_size_bytes, page_count
                FROM pdf_file_derivatives
                WHERE (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))
                  AND (paper_id = ? OR CAST(paper_id AS TEXT) = CAST(? AS TEXT))
                  AND status = 'CONFIRMED'
                  AND original_sha256 = ?
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (pid, pid, rec_id, rec_id, orig_sha),
            )
            row = cur.fetchone()
            if row and row[0]:
                rel_path = str(row[0]).replace("\\", "/").lstrip("/")
                abs_derived = (base_dir / rel_path).resolve()
                try:
                    abs_derived.relative_to(project_derived_root)
                    confined = True
                except ValueError:
                    confined = False

                if (
                    confined
                    and abs_derived.exists()
                    and has_pdf_magic_header(str(abs_derived))
                    and abs_derived.stat().st_size <= max_bytes
                    and (row[2] is None or int(row[2]) <= max_pages)
                ):
                    return True, str(abs_derived), None
        except sqlite3.OperationalError:
            pass
        finally:
            if conn is not None:
                conn.close()

    orig_mb = size_bytes / (1024.0 * 1024.0)
    limit_mb = max_bytes / (1024.0 * 1024.0)
    return (
        False,
        pdf_path,
        f"PDF ({orig_mb:.2f} MB) exceeds the {limit_mb:.2f} MB limit and has no approved derivative within limit. Open Oversized PDF Prep to prepare and confirm a validated derivative.",
    )
