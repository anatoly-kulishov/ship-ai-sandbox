import { useEffect, useState } from "react";

type Ticket = {
  id: number;
  subject: string;
  body: string;
  customer: string;
  category: string | null;
  route: string | null;
  status: string;
  priority: string;
  confidence: string | number | null;
};

type Proposal = {
  id: number;
  ticket_id: number;
  category: string;
  priority: string;
  status: string;
  route: string;
  confidence: string | number | null;
  reply_draft: string;
  decision_provider: string;
  reply_provider: string;
  origin: string;
  proposal_status: string;
};

type AuditRow = { id: number; action: string; payload: Record<string, unknown>; created_at: string };
type Detail = { ticket: Ticket; proposals: Proposal[]; audit: AuditRow[] };

const CATEGORIES = ["billing", "delivery", "technical", "other"];
const PRIORITIES = ["low", "normal", "high"];
const STATUSES = ["new", "in_progress", "waiting_customer", "closed"];
const ROUTES = ["operator", "senior", "refuse"];
const LOW_CONFIDENCE = 0.7;

const LABELS: Record<string, string> = {
  billing: "Оплата",
  delivery: "Доставка",
  technical: "Техника",
  other: "Другое",
  low: "Низкий",
  normal: "Обычный",
  high: "Высокий",
  new: "Новое",
  in_progress: "В работе",
  waiting_customer: "Ждём клиента",
  closed: "Закрыто",
  operator: "Оператор",
  senior: "Старший / ручной разбор",
  refuse: "Отказ",
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
}

export function App() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [mode, setMode] = useState<"idle" | "ai" | "manual">("idle");
  const [proposalId, setProposalId] = useState<number | null>(null);
  const [providers, setProviders] = useState({ decision_provider: "", reply_provider: "" });
  const [category, setCategory] = useState("other");
  const [priority, setPriority] = useState("normal");
  const [status, setStatus] = useState("new");
  const [route, setRoute] = useState("operator");
  const [confidence, setConfidence] = useState<number | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function loadTickets() {
    setTickets(await api("/api/tickets"));
  }

  async function loadDetail(id: number) {
    setDetail(await api(`/api/tickets/${id}`));
  }

  useEffect(() => {
    Promise.all([loadTickets(), api("/api/health")])
      .then(([, health]) => setProviders(health))
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (selectedId != null) {
      setMode("idle");
      setProposalId(null);
      setConfidence(null);
      setError("");
      loadDetail(selectedId).catch((e) => setError(e.message));
    }
  }, [selectedId]);

  async function analyze() {
    if (selectedId == null) return;
    setBusy(true);
    setError("");
    try {
      const p = (await api(`/api/tickets/${selectedId}/propose`, { method: "POST" })) as Proposal;
      setProposalId(p.id);
      setMode("ai");
      setCategory(p.category);
      setPriority(p.priority);
      setStatus(p.status);
      setRoute(p.route);
      setConfidence(Number(p.confidence));
      setReply(p.reply_draft);
      await loadDetail(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await loadDetail(selectedId);
    } finally {
      setBusy(false);
    }
  }

  function startManual() {
    setProposalId(null);
    setMode("manual");
    setConfidence(null);
    setError("");
    setCategory("other");
    setPriority("normal");
    setStatus("new");
    setRoute("operator");
    setReply("");
  }

  async function confirm() {
    if (selectedId == null) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "ai" && proposalId != null) {
        await api(`/api/proposals/${proposalId}/confirm`, { method: "POST" });
      } else {
        await api(`/api/tickets/${selectedId}/manual`, {
          method: "POST",
          body: JSON.stringify({ category, priority, status, route, reply_draft: reply }),
        });
      }
      setMode("idle");
      setProposalId(null);
      setConfidence(null);
      await Promise.all([loadDetail(selectedId), loadTickets()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await loadDetail(selectedId);
    } finally {
      setBusy(false);
    }
  }

  const lowConfidence = confidence != null && confidence < LOW_CONFIDENCE;

  return (
    <div className="layout">
      <aside>
        <h1>Обращения</h1>
        <p className="muted providers">
          Решение: {providers.decision_provider || "-"}<br />
          Текст: {providers.reply_provider || "-"}
        </p>
        <button className="secondary" onClick={() => loadTickets()}>Обновить</button>
        <ul className="tickets">
          {tickets.map((t) => (
            <li key={t.id} className={t.id === selectedId ? "active" : ""} onClick={() => setSelectedId(t.id)}>
              <strong>#{t.id} {t.subject}</strong>
              <span>{t.customer} · {LABELS[t.status] ?? t.status} · {LABELS[t.priority] ?? t.priority}</span>
            </li>
          ))}
        </ul>
      </aside>

      <main>
        {detail ? (
          <>
            <section className="card">
              <h2>#{detail.ticket.id} {detail.ticket.subject}</h2>
              <p className="muted">{detail.ticket.customer}</p>
              <p>{detail.ticket.body}</p>
              <p className="muted">
                Категория: {LABELS[detail.ticket.category ?? ""] ?? "-"} · Приоритет: {LABELS[detail.ticket.priority] ?? "-"} · Статус: {LABELS[detail.ticket.status] ?? "-"} · Маршрут: {LABELS[detail.ticket.route ?? ""] ?? "-"}
              </p>
              <div className="actions">
                <button onClick={analyze} disabled={busy}>Проанализировать</button>
                <button className="secondary" onClick={startManual} disabled={busy}>Обработать вручную</button>
              </div>
              {error && <p className="error">{error}</p>}
            </section>

            {mode !== "idle" && (
              <>
                {mode === "ai" && (
                  <section className={`card decision ${lowConfidence ? "warn" : ""}`}>
                    <h3>Решение модели <span className="badge">{LABELS[route] ?? route}</span></h3>
                    {lowConfidence ? (
                      <p className="warning">
                        Уверенность {Math.round((confidence ?? 0) * 100)}% ниже порога {Math.round(LOW_CONFIDENCE * 100)}%: обращение уходит на ручной разбор.
                      </p>
                    ) : (
                      <p className="muted">Уверенность: {Math.round((confidence ?? 0) * 100)}%</p>
                    )}
                    <div className="grid">
                      <label>
                        Категория
                        <select value={category} onChange={(e) => setCategory(e.target.value)}>
                          {CATEGORIES.map((c) => <option key={c} value={c}>{LABELS[c] ?? c}</option>)}
                        </select>
                      </label>
                      <label>
                        Приоритет
                        <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                          {PRIORITIES.map((p) => <option key={p} value={p}>{LABELS[p] ?? p}</option>)}
                        </select>
                      </label>
                      <label>
                        Статус
                        <select value={status} onChange={(e) => setStatus(e.target.value)}>
                          {STATUSES.map((s) => <option key={s} value={s}>{LABELS[s] ?? s}</option>)}
                        </select>
                      </label>
                      <label>
                        Маршрут
                        <select value={route} onChange={(e) => setRoute(e.target.value)}>
                          {ROUTES.map((r) => <option key={r} value={r}>{LABELS[r] ?? r}</option>)}
                        </select>
                      </label>
                    </div>
                  </section>
                )}

                <section className="card">
                  <h3>{mode === "ai" ? "Черновик ответа (Qwen)" : "Ручной вариант"}</h3>
                  {mode === "manual" && (
                    <div className="grid">
                      <label>
                        Категория
                        <select value={category} onChange={(e) => setCategory(e.target.value)}>
                          {CATEGORIES.map((c) => <option key={c} value={c}>{LABELS[c] ?? c}</option>)}
                        </select>
                      </label>
                      <label>
                        Приоритет
                        <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                          {PRIORITIES.map((p) => <option key={p} value={p}>{LABELS[p] ?? p}</option>)}
                        </select>
                      </label>
                      <label>
                        Статус
                        <select value={status} onChange={(e) => setStatus(e.target.value)}>
                          {STATUSES.map((s) => <option key={s} value={s}>{LABELS[s] ?? s}</option>)}
                        </select>
                      </label>
                      <label>
                        Маршрут
                        <select value={route} onChange={(e) => setRoute(e.target.value)}>
                          {ROUTES.map((r) => <option key={r} value={r}>{LABELS[r] ?? r}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                  <label>
                    Текст ответа
                    <textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
                  </label>
                  <div className="actions">
                    <button onClick={confirm} disabled={busy || !reply.trim()}>Подтвердить и применить</button>
                    <button className="secondary" onClick={() => setMode("idle")} disabled={busy}>Отмена</button>
                  </div>
                </section>
              </>
            )}

            <section className="card">
              <h3>История</h3>
              <ul className="audit">
                {detail.audit.map((row) => (
                  <li key={row.id}>
                    #{row.id} <strong>{row.action}</strong>{" "}
                    <span className="muted">
                      {row.action.includes("decision") || row.action.includes("reply")
                        ? JSON.stringify(row.payload).slice(0, 160)
                        : row.action.includes("confirmed") || row.action.includes("manual")
                          ? `confidence: ${String(row.payload.confidence ?? "-")}`
                          : `confidence: ${String((row.payload.decision as { confidence?: number } | undefined)?.confidence ?? "-")}`}
                    </span>
                  </li>
                ))}
                {detail.audit.length === 0 && <li className="muted">Пока пусто</li>}
              </ul>
            </section>
          </>
        ) : (
          <p className="muted">Выбери обращение слева</p>
        )}
      </main>
    </div>
  );
}
