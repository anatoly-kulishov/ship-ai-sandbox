#!/usr/bin/env bash
# Проверить локальный LLM: список моделей и короткий ответ в JSON.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi

BASE_URL="${1:-${LLM_BASE_URL:-http://127.0.0.1:8080/v1}}"
if [[ "${1:-}" == "smoke" ]]; then
  BASE_URL="${LLM_BASE_URL:-http://127.0.0.1:8080/v1}"
fi
API_KEY="${LLM_API_KEY:-local}"

echo "Модели:"
curl -s -m 5 "$BASE_URL/models" | head -c 400
echo

if [[ "${1:-}" == "smoke" ]]; then
  echo "Ответ модели:"
  curl -s -m 120 "$BASE_URL/chat/completions" \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $API_KEY" \
    -d '{
      "model": "local",
      "temperature": 0,
      "response_format": {"type": "json_object"},
      "messages": [
        {"role": "system", "content": "Отвечай только JSON."},
        {"role": "user", "content": "Верни JSON вида {\"ok\": true, \"lang\": \"ru\"}. Без пояснений."}
      ]
    }' | head -c 700
  echo
fi
