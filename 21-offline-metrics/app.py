"""Gradio UI for lesson 21: pass/fail, faithfulness and CI on the golden set."""

from __future__ import annotations

import sys
from pathlib import Path

import gradio as gr

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from runner import run_fixture, run_live  # noqa: E402
from lib import ui  # noqa: E402

HEADERS = ["id", "abstain", "pass", "faith", "reason", "answer"]


def summary(rep: dict) -> str:
    lines = [
        f"**pass {rep['passed']}/{rep['total']} = {rep['pass_rate']:.3f}** · "
        f"CI95 {rep['ci95'][0]:.3f}-{rep['ci95'][1]:.3f} (±{rep['margin']:.3f})",
        f"faithfulness mean **{rep['faithfulness_mean']}** на {rep['faithfulness_cases']} кейсах · "
        f"retrieve {rep['retrieve_hit']} · abstain {rep['abstain_ok']}",
        f"Кейсов для ±0.05: **{rep['needed_for_5pct']}**. "
        "На 28 кейсах разница меньше ±0.117 неотличима от шума.",
    ]
    if rep["failures"]:
        lines.append("Провалы: " + ", ".join(f"`{f['id']}` {f['reason']}" for f in rep["failures"]))
    return "\n\n".join(lines)


def as_rows(rep: dict) -> list[list]:
    return [
        [
            c["id"],
            "yes" if c["abstain"] else "",
            "pass" if c["passed"] else "FAIL",
            "-" if c["faithfulness"] is None else f"{c['faithfulness']:.2f}",
            c["reason"] or "-",
            c["answer"][:160],
        ]
        for c in rep["cases"]
    ]


def build() -> gr.Blocks:
    with ui.blocks("21 · Offline metrics") as demo:
        ui.lesson_shell(
            "21 · Offline metrics",
            "pass/fail + faithfulness + доверительный интервал. Без judge: детерминированно и дешево.",
            "21-offline-metrics.md",
        )
        initial = run_fixture()
        status = gr.Markdown(summary(initial))
        table = gr.Dataframe(
            headers=HEADERS,
            value=as_rows(initial),
            interactive=False,
            label="Кейсы",
        )
        with gr.Row():
            fixture_btn = gr.Button("Фикстура (без модели)", variant="primary")
            live_btn = gr.Button("Живой прогон (нужен ingest + LLM)", variant="secondary")

        def on_fixture():
            rep = run_fixture()
            return summary(rep), as_rows(rep)

        def on_live():
            try:
                rep = run_live()
            except Exception as exc:  # noqa: BLE001
                return f"**Живой прогон недоступен:** {exc}. Сначала `npm run check:10:ingest`.", []
            return summary(rep), as_rows(rep)

        fixture_btn.click(on_fixture, outputs=[status, table])
        live_btn.click(on_live, outputs=[status, table])
    return demo


if __name__ == "__main__":
    ui.launch(build(), port=8521)
