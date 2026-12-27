"""Run the golden set through the metrics: fixture (no model) or live RAG."""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from metrics import FIXTURE, RUNS_DIR, load_json, report  # noqa: E402

GOLDEN = ROOT / "20-evals" / "golden.json"


def run_fixture() -> dict:
    data = load_json(FIXTURE)
    return report(data["cases"], meta=data)


def run_live() -> dict:
    """Call the lesson 10 RAG for every golden case and save the run."""
    sys.path.insert(0, str(ROOT / "10-chroma-rag"))
    from store import DB_DIR  # type: ignore
    from answer import answer  # type: ignore

    if not DB_DIR.exists():
        raise SystemExit("vector_db отсутствует: сначала `npm run check:10:ingest`")

    golden = load_json(GOLDEN)
    records = []
    for item in golden["cases"]:
        row = dict(item)
        try:
            res = answer(str(item["question"]))
            row["answer"] = res["answer"]
            row["hits"] = [{"source": h["source"], "text": h["text"]} for h in res["hits"]]
            row["provider"] = res["provider"]
            row["model"] = res["model"]
        except Exception as exc:  # noqa: BLE001
            row["answer"] = ""
            row["hits"] = []
            row["error"] = f"{type(exc).__name__}: {exc}"
        records.append(row)

    meta = {
        "version": golden.get("version"),
        "provider": records[0].get("provider") if records else None,
        "model": records[0].get("model") if records else None,
    }
    rep = report(records, meta=meta)
    rep["cases"] = [
        {**case, "error": rec.get("error")} for case, rec in zip(rep["cases"], records)
    ]
    rep["errors"] = sum(1 for rec in records if rec.get("error"))

    RUNS_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = RUNS_DIR / f"{stamp}.json"
    out.write_text(json.dumps(rep, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    rep["run_path"] = str(out.relative_to(ROOT))
    return rep
