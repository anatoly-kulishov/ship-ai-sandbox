# Ассистент обработки обращений

Недели 2-4 плана: сотрудник открывает обращение → слой решения предлагает категорию, приоритет, статус, маршрут и confidence → генератор пишет черновик ответа → сотрудник редактирует и подтверждает → обычный код применяет изменение в тестовой CRM и пишет журнал.

Две модели:
- Решение: `jev_local` (JEV-9B Q4_K_M на `:8081`), `fake` для тестов.
- Черновик: `qwen_local` (Qwen3-8B Q4_K_M на `:8080`), `fake` для тестов.

## Запуск

```bash
cd project
npm install
npm run model:start:all      # Qwen3-8B :8080 + JEV-9B :8081
npm run db:reset             # таблицы и 6 синтетических обращений
npm run dev                  # API :3000 + UI :5173
```

Отдельно: `npm run model:start` (только Qwen), `npm run model:jev:start` (только JEV), `npm run model:stop:all`.

Без моделей: `DECISION_PROVIDER=fake LLM_PROVIDER=fake npm run dev:server`.

Собранный фронт на одном порту: `npm run build && npm start`, затем http://127.0.0.1:3000.

## Как пройти сценарий

1. Выбрать обращение слева, нажать «Проанализировать».
2. В блоке «Решение модели» проверить категорию, приоритет, статус, маршрут и уверенность. При confidence ниже 0.7 включается предупреждение и маршрут `senior` (ручной разбор).
3. В блоке «Черновик ответа» поправить текст при необходимости.
4. Нажать «Подтвердить и применить». Обращение обновляется, в истории `proposal_created` и `proposal_confirmed`.
5. Нажать «Обработать вручную» на другом обращении: тот же набор полей без моделей, в истории `manual_applied`.
6. Повторное подтверждение того же предложения даёт 409.

## Архитектура

| Слой | Файл | Что делает |
|---|---|---|
| UI | `web/src/App.tsx` | Список обращений, панель решения с confidence, черновик, ручной режим, история |
| API | `server/index.ts` | `GET /api/health`, `GET /api/tickets`, `GET /api/tickets/:id`, `POST /api/tickets/:id/propose`, `POST /api/proposals/:id/confirm`, `POST /api/tickets/:id/manual` |
| Схемы | `server/schema.ts` | Zod: `DecisionSchema`, `ReplySchema`, ручной ввод, `applyConfidenceGuard` |
| Решение | `server/decision.ts` | `jev_local` через `JEV_BASE_URL`, `fake`; решение без текста ответа |
| Текст | `server/llm.ts` | `qwen_local` через `LLM_BASE_URL`, `fake`; только `reply_draft` |
| БД | `server/db/schema.sql`, `reset.ts` | `tickets`, `proposals`, `audit_log`, 6 синтетических обращений |

Правила:
- JEV не пишет ответ клиенту, Qwen не выбирает маршрут и приоритет. Схемы раздельные.
- Модели не меняют БД. Невалидное решение даёт 422 и `decision_invalid`, невалидный черновик даёт 422 и `reply_invalid`.
- Confidence ниже `DECISION_MIN_CONFIDENCE` переводит маршрут в `senior`, кроме `refuse`.
- Изменение применяется только по `POST /confirm` в транзакции с блокировкой строки предложения.

## Переменные окружения

| Переменная | По умолчанию | Зачем |
|---|---|---|
| `DATABASE_URL` | `postgresql://localhost:5432/claims_assistant` | Postgres |
| `DECISION_PROVIDER` | `jev_local` | `jev_local` или `fake` |
| `DECISION_MIN_CONFIDENCE` | `0.7` | Порог ручного разбора |
| `JEV_BASE_URL` | `http://127.0.0.1:8081/v1` | API JEV-9B |
| `JEV_MODEL` | `jev-9b` | Имя модели в запросе |
| `LLM_PROVIDER` | `local` | `local` или `fake` |
| `LLM_BASE_URL` | `http://127.0.0.1:8080/v1` | API Qwen3-8B |
| `LLM_TIMEOUT_MS`, `JEV_TIMEOUT_MS` | `120000` | Таймауты вызовов |

## Проверки

```bash
cd project
npm test          # схемы, confidence guard, fake-провайдеры
npx tsc --noEmit
npm run build
```

Проверено 27.12.2026 с обоими локальными серверами:
- `GET /api/health`: `decision_provider=jev_local`, `reply_provider=qwen_local`.
- Обращение #3: `technical`, `confidence 0.95`, `route operator`, черновик на русском, 4.8 с.
- Обращение #6 (неполное): `other`, `confidence 0.6`, `route senior`, 3.1 с.
- Confirm #3 → тикет обновлён, повтор → 409, UI отдаётся на `:3000`.

## Ограничения

- Confidence из JSON-промпта JEV-9B в `llama-server` не калиброван, это эвристика. Типизированные решения с вероятностями требуют API JEV или отдельного запуска вне llama.cpp.
- 6 синтетических обращений, нет авторизации.
- Таймаут вызова моделей есть (fetch abort). Нет ретраев, ключей идемпотентности, очередей, регресс-тестов API в CI. Это недели 5-8.
