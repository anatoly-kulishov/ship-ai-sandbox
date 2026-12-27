#!/usr/bin/env bash
# Поднять локальный LLM как OpenAI-совместимый API (llama-server).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi

MODEL="${LLM_MODEL_PATH:-$HOME/models/qwen3-8b/Qwen3-8B-Q4_K_M.gguf}"
PORT="${LLM_PORT:-8080}"
CTX="${LLM_CTX:-4096}"
NGL="${LLM_NGL:-99}"
PARALLEL="${LLM_PARALLEL:-1}"
LOG_DIR="$ROOT/.llm"
PID_FILE="$LOG_DIR/server-$PORT.pid"
LOG_FILE="$LOG_DIR/server-$PORT.log"

mkdir -p "$LOG_DIR"

if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  echo "llama-server уже запущен: pid $(cat "$PID_FILE"), http://127.0.0.1:$PORT/v1"
  exit 0
fi

if [[ ! -f "$MODEL" ]]; then
  echo "Нет файла модели: $MODEL" >&2
  exit 1
fi

# 24 ГБ RAM: один слот, 4096 контекст, q8 KV-кэш и меньший батч,
# иначе 15 ГБ весов плюс 4 слота по 8192 уводят систему в swap.
nohup llama-server \
  -m "$MODEL" \
  -ngl "$NGL" \
  -c "$CTX" \
  -np "$PARALLEL" \
  -fa on \
  -b 512 -ub 512 \
  -ctk q8_0 -ctv q8_0 \
  --reasoning off \
  --port "$PORT" \
  >"$LOG_FILE" 2>&1 &
echo $! >"$PID_FILE"

for _ in $(seq 1 120); do
  # /v1/models отвечает 503 "Loading model", пока веса грузятся.
  if curl -s -m 2 "http://127.0.0.1:$PORT/v1/models" | grep -q '"models":\[{'; then
    echo "llama-server готов: pid $(cat "$PID_FILE"), http://127.0.0.1:$PORT/v1"
    exit 0
  fi
  if ! kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    echo "llama-server упал, лог: $LOG_FILE" >&2
    tail -20 "$LOG_FILE" >&2
    exit 1
  fi
  sleep 1
done

echo "llama-server не ответил за 120 с, лог: $LOG_FILE" >&2
exit 1
