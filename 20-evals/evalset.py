"""Golden set for Fitllm RAG. Facts must exist in the named source file."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

SET_PATH = Path(__file__).resolve().parent / "golden.json"
KB_DIR = ROOT / "knowledge-base"
MIN_CASES = 20
MAX_CASES = 30


def load_set() -> dict[str, Any]:
    return json.loads(SET_PATH.read_text(encoding="utf-8"))


def cases() -> list[dict[str, Any]]:
    raw = load_set().get("cases")
    if not isinstance(raw, list):
        raise ValueError("golden.json: cases must be a list")
    return raw


def _norm(text: str) -> str:
    out = str(text).casefold().replace("ё", "е").replace("**", "").replace("`", "")
    return " ".join(out.split())


def validate() -> list[str]:
    """Return human-readable errors. Empty list means the set is consistent."""
    data = load_set()
    errors: list[str] = []
    version = data.get("version")
    if not isinstance(version, str) or not version.strip():
        errors.append("missing version")

    items = data.get("cases")
    if not isinstance(items, list):
        return errors + ["cases is not a list"]
    if not MIN_CASES <= len(items) <= MAX_CASES:
        errors.append(f"need {MIN_CASES}-{MAX_CASES} cases, got {len(items)}")

    seen: set[str] = set()
    grounded = 0
    for item in items:
        cid = str(item.get("id") or "")
        if not cid:
            errors.append("case without id")
            continue
        if cid in seen:
            errors.append(f"{cid}: duplicate id")
        seen.add(cid)

        question = str(item.get("question") or "").strip()
        fact = str(item.get("fact") or "").strip()
        abstain = bool(item.get("abstain"))
        source = item.get("source")
        if not question or not fact:
            errors.append(f"{cid}: question and fact are required")
            continue

        if abstain:
            if source not in (None, ""):
                errors.append(f"{cid}: abstain case must not have a source")
            if "не знаю" not in fact.casefold():
                errors.append(f"{cid}: abstain fact must say «не знаю»")
            if item.get("expect_any"):
                errors.append(f"{cid}: abstain case must not have expect_any")
            continue

        grounded += 1
        if not isinstance(source, str) or not source.endswith(".md"):
            errors.append(f"{cid}: source must be a markdown path")
            continue
        path = KB_DIR / source
        if not path.is_file():
            errors.append(f"{cid}: missing file {source}")
            continue
        text = path.read_text(encoding="utf-8")
        if fact.casefold() not in text.casefold():
            errors.append(f"{cid}: fact not in {source}")
            continue

        expect = item.get("expect_any")
        if not isinstance(expect, list) or not expect:
            errors.append(f"{cid}: expect_any must be a non-empty list")
            continue
        for phrase in expect:
            needle = _norm(str(phrase))
            if not needle:
                errors.append(f"{cid}: empty expect_any phrase")
            elif needle not in _norm(text):
                errors.append(f"{cid}: expect_any «{phrase}» not in {source}")

    if grounded < MIN_CASES:
        errors.append(f"need at least {MIN_CASES} grounded cases, got {grounded}")
    return errors


def retrieve_hits(*, top_k: int = 4) -> list[dict[str, Any]]:
    """Ask lesson 10 Chroma whether top-k contains the expected source."""
    sys.path.insert(0, str(ROOT / "10-chroma-rag"))
    from store import retrieve  # type: ignore

    rows: list[dict[str, Any]] = []
    for item in cases():
        if item.get("abstain"):
            continue
        hits = retrieve(str(item["question"]), top_k=top_k)
        sources = [h.get("source") for h in hits]
        ok = item["source"] in sources
        rows.append(
            {
                "id": item["id"],
                "ok": ok,
                "expect": item["source"],
                "got": sources,
            }
        )
    return rows
