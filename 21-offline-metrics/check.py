"""CLI for lesson 21: offline metrics on the golden set.

    npm run check:21                          # фикстура, без модели и сети
    npm run check:21:live                     # живой RAG, пишет runs/<ts>.json
    npm run check:21:compare -- a.json b.json # два прогона рядом
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from metrics import MIN_PASS_RATE, compare, load_json  # noqa: E402
from runner import run_fixture, run_live  # noqa: E402


def print_report(rep: dict) -> None:
    print(f"version={rep['version']} cases={rep['total']} provider={rep['provider'] or '-'}")
    print(
        f"pass: {rep['passed']}/{rep['total']} = {rep['pass_rate']:.3f}"
        f" · CI95 {rep['ci95'][0]:.3f}-{rep['ci95'][1]:.3f} (±{rep['margin']:.3f})"
    )
    if rep["faithfulness_mean"] is not None:
        print(
            f"faithfulness mean: {rep['faithfulness_mean']:.3f} "
            f"on {rep['faithfulness_cases']} cases"
        )
    print(f"retrieve: source in top-4 {rep['retrieve_hit']} · abstain {rep['abstain_ok']}")
    print(f"для ±0.05 нужно кейсов: {rep['needed_for_5pct']}")
    errored = {c["id"]: c.get("error") for c in rep["cases"] if c.get("error")}
    if errored:
        print(f"ошибок вызова: {len(errored)}/{rep['total']}")
        for cid, err in list(errored.items())[:3]:
            print(f"  {cid}: {str(err)[:140]}")
    if rep.get("run_path"):
        print(f"run saved: {rep['run_path']}")
    failed = [row for row in rep["failures"] if row["id"] not in errored]
    if failed:
        print("failures:")
        for row in failed:
            print(f"  {row['id']}: {row['reason']}")


def main() -> None:
    args = sys.argv[1:]
    cmd = args[0] if args else "fixture"

    if cmd == "compare":
        if len(args) < 3:
            raise SystemExit("usage: check.py compare <before.json> <after.json>")
        res = compare(load_json(Path(args[1])), load_json(Path(args[2])))
        before, after = res["before"], res["after"]
        print(f"before: {before['pass_rate']} CI {before['ci95']} n={before['total']}")
        print(f"after:  {after['pass_rate']} CI {after['ci95']} n={after['total']}")
        print(f"delta:  {res['delta']:+.3f}")
        if res["ci_overlap"]:
            print("интервалы пересекаются: разницу нельзя считать доказанной")
        print(f"fixed: {res['fixed'] or '-'}")
        print(f"broken: {res['broken'] or '-'}")
        return

    if cmd == "live":
        rep = run_live()
        print_report(rep)
        if rep.get("errors") == rep["total"]:
            print("FAIL: ни один кейс не дошёл до модели. Проверь ingest и провайдера.")
            raise SystemExit(1)
        return

    rep = run_fixture()
    print_report(rep)
    if rep["pass_rate"] < MIN_PASS_RATE:
        print(f"FAIL: pass_rate {rep['pass_rate']:.3f} < {MIN_PASS_RATE}")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
