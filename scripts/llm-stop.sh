#!/usr/bin/env bash
# Остановить локальный llama-server, запущенный scripts/llm-start.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
PORT="${LLM_PORT:-${1:-8080}}"
PID_FILE="$ROOT/.llm/server-$PORT.pid"

if [[ ! -f "$PID_FILE" ]]; then
  echo "llama-server не запущен (нет .llm/server-$PORT.pid)"
  exit 0
fi

PID="$(cat "$PID_FILE")"
if kill -0 "$PID" 2>/dev/null; then
  kill "$PID"
  for _ in $(seq 1 20); do
    kill -0 "$PID" 2>/dev/null || break
    sleep 1
  done
  kill -0 "$PID" 2>/dev/null && kill -9 "$PID" || true
  echo "llama-server остановлен: pid $PID"
else
  echo "Процесс $PID уже не работает"
fi

rm -f "$PID_FILE"
