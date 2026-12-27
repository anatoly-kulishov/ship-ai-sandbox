"""Gradio UI for lesson 20 — golden set browser."""

from __future__ import annotations

import sys
from pathlib import Path

import gradio as gr

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from evalset import load_set, retrieve_hits, validate
from lib import ui


def build() -> gr.Blocks:
    with ui.blocks("20 · Golden set") as demo:
        ui.lesson_shell(
            "20 · Golden set",
            "20-30 вопросов по Fitllm: факт обязан лежать в source. Версия набора в git.",
            "20-evals.md",
        )
        data = load_set()
        gr.Markdown(f"Версия **{data['version']}** · кейсов **{len(data['cases'])}**")
        table = gr.Dataframe(
            headers=["id", "abstain", "source", "question", "fact", "expect_any"],
            value=[
                [
                    c["id"],
                    "yes" if c.get("abstain") else "",
                    c.get("source") or "-",
                    c["question"],
                    c["fact"],
                    ", ".join(c.get("expect_any") or []) or "-",
                ]
                for c in data["cases"]
            ],
            interactive=False,
            label="Набор",
        )
        check_btn = gr.Button("Проверить набор", variant="primary")
        retrieve_btn = gr.Button("Retrieve: source в top-4", variant="secondary")
        status = gr.Markdown()

        def on_check():
            errors = validate()
            if errors:
                return "**FAIL**\n\n" + "\n".join(f"- {e}" for e in errors)
            return "**OK** · факты найдены в указанных файлах базы"

        def on_retrieve():
            try:
                rows = retrieve_hits()
            except Exception as exc:  # noqa: BLE001
                return f"**Retrieve недоступен:** {exc}. Сначала `npm run check:10:ingest`."
            hit = sum(1 for row in rows if row["ok"])
            misses = [row["id"] for row in rows if not row["ok"]]
            tail = f" Промахи: {', '.join(misses)}." if misses else ""
            return f"**{hit}/{len(rows)}** source попал в top-4.{tail}"

        check_btn.click(on_check, outputs=[status])
        retrieve_btn.click(on_retrieve, outputs=[status])
    return demo


if __name__ == "__main__":
    ui.launch(build(), port=8520)
