import { useEffect, useState } from "react";

type Ticket = {
  id: number;
  subject: string;
  body: string;
  customer: string;
  category: string | null;
  status: string;
  priority: string;
};

type Proposal = {
  id: number;
  ticket_id: number;
  category: string;
  reply_draft: string;
  crm_change: { priority: string; status: string };
  origin: string;
  status: string;
};

type AuditRow = {
  id: number;
  action: string;
  payload: unknown;
  created_at: string;
};

type Detail = { ticket: Ticket; proposals: Proposal[]; audit: AuditRow[] };

const CATEGORIES = ["billing", "delivery", "technical", "other"];
const PRIORITIES = ["low", "normal", "high"];
const STATUSES = ["new", "in_progress", "waiting_customer", "closed"];

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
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
  const [category, setCategory] = useState("other");
  const [reply, setReply] = useState("");
  const [priority, setPriority] = useState("normal");
  const [status, setStatus] = useState("in_progress");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function loadTickets() {
    setTickets(await api("/api/tickets"));
  }

  async function loadDetail(id: number) {
    setDetail(await api(`/api/tickets/${id}`));
  }

  useEffect(() => {
    loadTickets().catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (selectedId != null) {
      setMode("idle");
      setProposalId(null);
      setError("");
      loadDetail(selectedId).catch((e) => setError(e.message));
    }
  }, [selectedId]);

  function applyForm(p: Proposal) {
    setCategory(p.category);
    setReply(p.reply_draft);
    setPriority(p.crm_change.priority);
    setStatus(p.crm_change.status);
  }

  async function propose() {
    if (selectedId == null) return;
    setBusy(true);
    setError("");
    try {
      const p = (await api(`/api/tickets/${selectedId}/propose`, { method: "POST" })) as Proposal;
      setProposalId(p.id);
      setMode("ai");
      applyForm(p);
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
    setError("");
    setCategory("other");
    setReply("");
    setPriority("normal");
    setStatus("in_progress");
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
          body: JSON.stringify({
            category,
            reply_draft: reply,
            crm_change: { priority, status },
          }),
        });
      }
      setMode("idle");
      setProposalId(null);
      await Promise.all([loadDetail(selectedId), loadTickets()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await loadDetail(selectedId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="layout">
      <aside>
        <h1>Обращения</h1>
        <button className="secondary" onClick={() => loadTickets()}>
          Обновить
        </button>
        <ul className="tickets">
          {tickets.map((t) => (
            <li
              key={t.id}
              className={t.id === selectedId ? "active" : ""}
              onClick={() => setSelectedId(t.id)}
            >
              <strong>#{t.id} {t.subject}</strong>
              <span>{t.customer} · {t.status} · {t.priority}</span>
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
                Категория: {detail.ticket.category ?? "-"} · Приоритет: {detail.ticket.priority} · Статус: {detail.ticket.status}
              </p>
              <div className="actions">
                <button onClick={propose} disabled={busy}>Предложить с ИИ</button>
                <button className="secondary" onClick={startManual} disabled={busy}>Обработать вручную</button>
              </div>
              {error && <p className="error">{error}</p>}
            </section>

            {mode !== "idle" && (
              <section className="card">
                <h3>{mode === "ai" ? "Предложение ИИ: проверьте и подтвердите" : "Ручной вариант"}</h3>
                <label>
                  Категория
                  <select value={category} onChange={(e) => setCategory(e.target.value)}>
                    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
                <label>
                  Черновик ответа
                  <textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
                </label>
                <label>
                  Изменение CRM: приоритет
                  <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                    {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                  </select>
                </label>
                <label>
                  Изменение CRM: статус
                  <select value={status} onChange={(e) => setStatus(e.target.value)}>
                    {STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <div className="actions">
                  <button onClick={confirm} disabled={busy || !reply.trim()}>
                    Подтвердить и применить
                  </button>
                  <button className="secondary" onClick={() => setMode("idle")} disabled={busy}>
                    Отмена
                  </button>
                </div>
              </section>
            )}

            <section className="card">
              <h3>История</h3>
              <ul className="audit">
                {detail.audit.map((row) => (
                  <li key={row.id}>
                    #{row.id} {row.action} <span className="muted">{row.created_at}</span>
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
