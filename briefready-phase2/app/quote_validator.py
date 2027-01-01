"""Deterministic quotation validation engine wrapper.

Uses the compiled Rust/PyO3 module (`briefready_validator`) when available.
Falls back to an identical deterministic Python implementation when Rust is not installed,
always reporting the active engine explicitly so LLMs are never treated as source of truth.
"""
import re

try:
    import briefready_validator as _rust_mod  # type: ignore
except ImportError:
    _rust_mod = None

_TRANSLATE = str.maketrans(
    {
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2013": "-",
        "\u2014": "-",
        "\u00a0": " ",
    }
)


def _normalize_with_map(text: str) -> tuple[str, list[int]]:
    norm: list[str] = []
    idx_map: list[int] = []
    prev_space = True
    for i, ch in enumerate(text):
        mapped = ch.translate(_TRANSLATE)
        if mapped.isspace():
            if not prev_space:
                norm.append(" ")
                idx_map.append(i)
                prev_space = True
        else:
            for lc in mapped.lower():
                norm.append(lc)
                idx_map.append(i)
            prev_space = False
    if norm and norm[-1] == " ":
        norm.pop()
        idx_map.pop()
    return "".join(norm), idx_map


def _python_validate(quote: str, source: str) -> dict:
    q_trim = (quote or "").strip()
    if not q_trim:
        return {"valid": False, "status": "empty_quote", "start": None, "end": None, "engine": "python-fallback"}
    if not (source or "").strip():
        return {"valid": False, "status": "empty_source", "start": None, "end": None, "engine": "python-fallback"}

    pos = source.find(q_trim)
    if pos != -1:
        return {
            "valid": True,
            "status": "exact",
            "start": pos,
            "end": pos + len(q_trim),
            "engine": "python-fallback",
        }

    norm_source, src_map = _normalize_with_map(source)
    norm_quote, _ = _normalize_with_map(q_trim)
    if norm_quote:
        npos = norm_source.find(norm_quote)
        if npos != -1:
            orig_start = src_map[npos]
            orig_end = src_map[npos + len(norm_quote) - 1] + 1
            return {
                "valid": True,
                "status": "normalized",
                "start": orig_start,
                "end": orig_end,
                "engine": "python-fallback",
            }

    return {"valid": False, "status": "mismatch", "start": None, "end": None, "engine": "python-fallback"}


def active_engine() -> str:
    return "rust-pyo3" if _rust_mod is not None else "python-fallback"


def validate_quotation(quote: str, source: str) -> dict:
    if _rust_mod is not None:
        return dict(_rust_mod.validate_quotation(quote, source))
    return _python_validate(quote, source)


def validate_requirements_sources(requirements: list[dict], combined_source: str) -> tuple[list[dict], dict]:
    """Attach deterministic validation results to every extracted requirement."""
    stats = {"engine": active_engine(), "verified": 0, "mismatched": 0, "skipped_system": 0}
    out = []
    for req in requirements:
        src = (req.get("src") or "").strip()
        # System-generated gap markers cite missing fields rather than direct source quotes
        if src.startswith("Missing from project brief") or src.startswith("Inferred gap") or src == "Manual entry":
            stats["skipped_system"] += 1
            out.append({**req, "quote_validation": {"valid": True, "status": "system_note", "engine": active_engine()}})
            continue
        res = validate_quotation(src, combined_source)
        if res["valid"]:
            stats["verified"] += 1
        else:
            stats["mismatched"] += 1
        out.append({**req, "quote_validation": res})
    return out, stats
