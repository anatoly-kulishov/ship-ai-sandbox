"""Offline RAG metrics for lesson 21: pass/fail, lexical faithfulness, Wilson CI.

No LLM judge here. Judge is lesson 22: this file must stay cheap and deterministic.

Three rules:
  - grounded case passes when the expected fact is in the answer AND in the retrieved context
  - abstain case passes when the model refuses with «не знаю»
  - faithfulness = share of answer sentences whose words are covered by the context
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

SET_PATH = ROOT / "20-evals" / "golden.json"
FIXTURE = Path(__file__).resolve().parent / "answers.sample.json"
RUNS_DIR = Path(__file__).resolve().parent / "runs"

ABSTAIN_PHRASE = "не знаю"
MIN_PASS_RATE = 0.7
Z95 = 1.96
MIN_SENTENCE_TOKENS = 3

STOPWORDS = frozenset(
    """
    а без более бы был была были было быть в вам вас вдруг во вот все всё всегда
    всего всех вы где да даже для до его ее её если есть еще ещё же за здесь и из
    или им их к как ко когда кто ли либо мне может мы на над надо наш не него нее
    неё нет ни них но ну о об один он она они оно от очень по под при с со так там
    те тем то тоже тут ты у уже хотя чего чем через что чтобы чья эта эти это я
    the a an and are as at be by for in is it of on or that this to was with
    """.split()
)

_WORD = re.compile(r"[a-zа-я0-9]+")
_SENTENCE = re.compile(r"(?<=[.!?])\s+|\n+")


def norm(text: str) -> str:
    """Casefold, ё→е, drop markdown noise. «слой **поиска**» → «слой поиска»."""
    out = str(text or "").casefold().replace("ё", "е")
    out = out.replace("**", "").replace("`", "").replace("*", "")
    return re.sub(r"\s+", " ", out).strip()


def tokens(text: str) -> list[str]:
    return [w for w in _WORD.findall(norm(text)) if len(w) >= 2 and w not in STOPWORDS]


def _contains_all_tokens(fact_tokens: list[str], text_tokens: set[str]) -> bool:
    return bool(fact_tokens) and all(t in text_tokens for t in fact_tokens)


def fact_present(fact: str, text: str) -> bool:
    """Substring first, then all content words. Handles «банки, бицуха и руки»."""
    if not fact or not text:
        return False
    if norm(fact) in norm(text):
        return True
    return _contains_all_tokens(tokens(fact), set(tokens(text)))


def sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENTENCE.split(str(text or "")) if s.strip()]


def faithfulness(
    answer: str, context: str, *, threshold: float = 0.6
) -> dict[str, Any]:
    """Share of answer sentences whose words are supported by the context.

    Lexical, no stemming and no synonyms. Good enough to catch invented numbers
    and foreign facts, not good enough to grade wording. That gap is lesson 22.
    """
    context_tokens = set(tokens(context))
    parts = [s for s in sentences(answer) if len(tokens(s)) >= MIN_SENTENCE_TOKENS]
    if not parts:
        # Very short answer («Предплечье - не плечи»): grade it instead of scoring 0.
        parts = [s for s in sentences(answer) if tokens(s)]
    if not parts:
        return {"score": 0.0, "sentences": 0, "unsupported": []}

    unsupported: list[str] = []
    for sentence in parts:
        words = tokens(sentence)
        hit = sum(1 for w in words if w in context_tokens)
        if hit / len(words) < threshold:
            unsupported.append(sentence)

    score = (len(parts) - len(unsupported)) / len(parts)
    return {
        "score": round(score, 3),
        "sentences": len(parts),
        "unsupported": unsupported,
    }


def context_of(hits: list[dict[str, Any]]) -> str:
    return "\n\n".join(str(h.get("text") or "") for h in hits)


def sources_of(hits: list[dict[str, Any]]) -> list[str]:
    return [str(h.get("source") or "") for h in hits]


def evaluate(record: dict[str, Any], *, top_k: int = 4) -> dict[str, Any]:
    """Score one case: a golden item plus the model answer and the retrieved hits."""
    answer = str(record.get("answer") or "")
    hits = list(record.get("hits") or [])[:top_k]
    context = context_of(hits)
    fact = str(record.get("fact") or "")
    abstain = bool(record.get("abstain"))

    row: dict[str, Any] = {
        "id": record.get("id"),
        "abstain": abstain,
        "answer": answer,
        "faithfulness": None,
        "reason": "",
    }

    if abstain:
        refused = ABSTAIN_PHRASE in norm(answer)
        row.update(
            passed=refused,
            reason="" if refused else "не отказал, хотя факта нет в базе",
            checks={"refused": refused},
        )
        return row

    in_context = fact_present(fact, context)
    in_answer = fact_present(fact, answer)
    expect = [str(e) for e in (record.get("expect_any") or [])]
    expect_hit = [e for e in expect if fact_present(e, answer)]
    if expect:
        # Short extract is a right answer too («2024», «retrieve», «Zone: waist»).
        in_answer = in_answer or bool(expect_hit)
    retrieval_hit = str(record.get("source") or "") in sources_of(hits)
    refused = ABSTAIN_PHRASE in norm(answer)
    faith = faithfulness(answer, context)

    passed = in_context and in_answer
    reason = ""
    if not passed:
        if not in_context:
            reason = "факта нет в найденных чанках"
        elif refused and not in_answer:
            reason = "зря отказался, факт был в контексте"
        else:
            reason = "факт не попал в ответ"

    row.update(
        passed=passed,
        reason=reason,
        faithfulness=faith["score"],
        checks={
            "retrieval_hit": retrieval_hit,
            "fact_in_context": in_context,
            "fact_in_answer": in_answer,
            "expect_hit": expect_hit,
            "unsupported": faith["unsupported"],
        },
    )
    return row


def wilson(passed: int, total: int, *, z: float = Z95) -> tuple[float, float]:
    """95% interval for a share. 25/28 is not «89%», it is «73-96%»."""
    if total <= 0:
        return (0.0, 0.0)
    p = passed / total
    denom = 1 + z * z / total
    centre = (p + z * z / (2 * total)) / denom
    spread = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / denom
    return (max(0.0, centre - spread), min(1.0, centre + spread))


def sample_size(p: float = 0.5, *, margin: float = 0.05, z: float = Z95) -> int:
    """How many cases to keep the interval within ±margin."""
    return math.ceil(z * z * p * (1 - p) / (margin * margin))


def report(records: list[dict[str, Any]], *, meta: dict[str, Any] | None = None) -> dict[str, Any]:
    rows = [evaluate(r) for r in records]
    total = len(rows)
    passed = sum(1 for r in rows if r["passed"])
    lo, hi = wilson(passed, total)

    faith_rows = [r for r in rows if r["faithfulness"] is not None]
    faith_mean = (
        round(sum(float(r["faithfulness"]) for r in faith_rows) / len(faith_rows), 3)
        if faith_rows
        else None
    )
    grounded = [r for r in rows if not r["abstain"]]
    retrieve_hit = sum(1 for r in grounded if r["checks"].get("retrieval_hit"))

    return {
        "version": (meta or {}).get("version"),
        "provider": (meta or {}).get("provider"),
        "model": (meta or {}).get("model"),
        "total": total,
        "passed": passed,
        "pass_rate": round(passed / total, 3) if total else 0.0,
        "ci95": [round(lo, 3), round(hi, 3)],
        "margin": round((hi - lo) / 2, 3),
        "needed_for_5pct": sample_size(0.5, margin=0.05),
        "faithfulness_mean": faith_mean,
        "faithfulness_cases": len(faith_rows),
        "retrieve_hit": f"{retrieve_hit}/{len(grounded)}",
        "abstain_ok": f"{sum(1 for r in rows if r['abstain'] and r['passed'])}"
        f"/{sum(1 for r in rows if r['abstain'])}",
        "failures": [
            {"id": r["id"], "reason": r["reason"]} for r in rows if not r["passed"]
        ],
        "cases": rows,
    }


def compare(before: dict[str, Any], after: dict[str, Any]) -> dict[str, Any]:
    """Diff two reports: pass rate, intervals, and per-case flips."""
    old = {c["id"]: c["passed"] for c in before.get("cases", [])}
    new = {c["id"]: c["passed"] for c in after.get("cases", [])}
    fixed = sorted(cid for cid in old if cid in new and not old[cid] and new[cid])
    broken = sorted(cid for cid in old if cid in new and old[cid] and not new[cid])
    delta = round(float(after.get("pass_rate") or 0) - float(before.get("pass_rate") or 0), 3)
    return {
        "before": {
            "pass_rate": before.get("pass_rate"),
            "ci95": before.get("ci95"),
            "total": before.get("total"),
        },
        "after": {
            "pass_rate": after.get("pass_rate"),
            "ci95": after.get("ci95"),
            "total": after.get("total"),
        },
        "delta": delta,
        "ci_overlap": not (
            float(after.get("ci95", [0, 1])[0]) > float(before.get("ci95", [0, 1])[1])
            or float(before.get("ci95", [0, 1])[0]) > float(after.get("ci95", [0, 1])[1])
        ),
        "fixed": fixed,
        "broken": broken,
    }


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))
