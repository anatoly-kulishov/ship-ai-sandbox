"""CLI smoke for lesson 20 — golden set is versioned and grounded in the KB."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from evalset import load_set, retrieve_hits, validate  # noqa: E402


def main() -> None:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "validate"
    data = load_set()
    items = data["cases"]
    grounded = sum(1 for c in items if not c.get("abstain"))
    abstain = len(items) - grounded
    print(f"version={data['version']} cases={len(items)} grounded={grounded} abstain={abstain}")

    errors = validate()
    if errors:
        print("FAIL")
        for err in errors:
            print(f"- {err}")
        raise SystemExit(1)
    print("validate: ok")

    if cmd == "retrieve":
        try:
            rows = retrieve_hits()
        except Exception as exc:  # noqa: BLE001
            print(f"retrieve_skip: {exc}")
            print("Сначала: npm run check:10:ingest")
            raise SystemExit(1) from exc
        hit = sum(1 for row in rows if row["ok"])
        print(f"retrieve: {hit}/{len(rows)} source in top-4")
        for row in rows:
            if not row["ok"]:
                print(f"  miss {row['id']} expect={row['expect']} got={row['got']}")
        if not rows or hit / len(rows) < 0.6:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
