import express from "express";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./db/pool.js";
import { getDecisionProvider } from "./decision.js";
import { getReplyProvider } from "./llm.js";
import { ManualInputSchema } from "./schema.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

async function log(
  client: { query: typeof pool.query },
  ticketId: number | null,
  proposalId: number | null,
  action: string,
  payload: unknown,
) {
  await client.query(
    "INSERT INTO audit_log (ticket_id, proposal_id, action, payload) VALUES ($1, $2, $3, $4)",
    [ticketId, proposalId, action, JSON.stringify(payload)],
  );
}

app.get("/api/health", async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({
    ok: true,
    decision_provider: getDecisionProvider().name,
    reply_provider: getReplyProvider().name,
  });
});

app.get("/api/tickets", async (_req, res) => {
  const { rows } = await pool.query("SELECT * FROM tickets ORDER BY id");
  res.json(rows);
});

app.get("/api/tickets/:id", async (req, res) => {
  const id = Number(req.params.id);
  const ticket = await pool.query("SELECT * FROM tickets WHERE id = $1", [id]);
  if (!ticket.rows[0]) return res.status(404).json({ error: "Обращение не найдено" });
  const proposals = await pool.query(
    "SELECT * FROM proposals WHERE ticket_id = $1 ORDER BY id DESC",
    [id],
  );
  const audit = await pool.query(
    "SELECT * FROM audit_log WHERE ticket_id = $1 ORDER BY id DESC",
    [id],
  );
  res.json({ ticket: ticket.rows[0], proposals: proposals.rows, audit: audit.rows });
});

app.post("/api/tickets/:id/propose", async (req, res) => {
  const id = Number(req.params.id);
  const ticket = await pool.query("SELECT * FROM tickets WHERE id = $1", [id]);
  if (!ticket.rows[0]) return res.status(404).json({ error: "Обращение не найдено" });

  const decisionProvider = getDecisionProvider();
  let decision;
  try {
    decision = await decisionProvider.decide(ticket.rows[0]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await log(pool, id, null, "decision_invalid", { error: message, provider: decisionProvider.name });
    return res.status(422).json({ error: `Решение модели не прошло проверку: ${message}` });
  }

  const replyProvider = getReplyProvider();
  let reply;
  try {
    reply = await replyProvider.generateReply(ticket.rows[0], decision);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await log(pool, id, null, "reply_invalid", {
      error: message,
      provider: replyProvider.name,
      decision,
    });
    return res.status(422).json({ error: `Черновик ответа не прошёл проверку: ${message}` });
  }

  const inserted = await pool.query(
    `INSERT INTO proposals
      (ticket_id, category, priority, status, route, confidence, reply_draft, decision_provider, reply_provider, origin)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ai') RETURNING *`,
    [
      id,
      decision.category,
      decision.priority,
      decision.status,
      decision.route,
      decision.confidence,
      reply.reply_draft,
      decisionProvider.name,
      replyProvider.name,
    ],
  );
  await log(pool, id, inserted.rows[0].id, "proposal_created", {
    origin: "ai",
    decision_provider: decisionProvider.name,
    reply_provider: replyProvider.name,
    decision,
  });
  res.status(201).json(inserted.rows[0]);
});

app.post("/api/proposals/:id/confirm", async (req, res) => {
  const id = Number(req.params.id);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const proposalResult = await client.query(
      "SELECT * FROM proposals WHERE id = $1 FOR UPDATE",
      [id],
    );
    const proposal = proposalResult.rows[0];
    if (!proposal) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Предложение не найдено" });
    }
    if (proposal.proposal_status !== "pending") {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Предложение уже обработано" });
    }

    const updated = await client.query(
      `UPDATE tickets
       SET category = $1, priority = $2, status = $3, route = $4, confidence = $5, updated_at = now()
       WHERE id = $6 RETURNING *`,
      [
        proposal.category,
        proposal.priority,
        proposal.status,
        proposal.route,
        proposal.confidence,
        proposal.ticket_id,
      ],
    );
    await client.query(
      "UPDATE proposals SET proposal_status = 'confirmed', decided_at = now() WHERE id = $1",
      [id],
    );
    await log(client, proposal.ticket_id, id, "proposal_confirmed", {
      category: proposal.category,
      priority: proposal.priority,
      status: proposal.status,
      route: proposal.route,
      confidence: proposal.confidence,
    });
    await client.query("COMMIT");
    res.json({ ticket: updated.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  } finally {
    client.release();
  }
});

app.post("/api/tickets/:id/manual", async (req, res) => {
  const id = Number(req.params.id);
  const parsed = ManualInputSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({ error: "Проверьте поля формы", details: parsed.error.flatten() });
  }
  const input = parsed.data;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const ticket = await client.query("SELECT * FROM tickets WHERE id = $1", [id]);
    if (!ticket.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Обращение не найдено" });
    }
    const inserted = await client.query(
      `INSERT INTO proposals
        (ticket_id, category, priority, status, route, confidence, reply_draft, decision_provider, reply_provider, origin, proposal_status, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'manual', 'manual', 'manual', 'confirmed', now()) RETURNING *`,
      [
        id,
        input.category,
        input.priority,
        input.status,
        input.route,
        null,
        input.reply_draft,
      ],
    );
    const updated = await client.query(
      `UPDATE tickets
       SET category = $1, priority = $2, status = $3, route = $4, confidence = NULL, updated_at = now()
       WHERE id = $5 RETURNING *`,
      [input.category, input.priority, input.status, input.route, id],
    );
    await log(client, id, inserted.rows[0].id, "manual_applied", {
      category: input.category,
      priority: input.priority,
      status: input.status,
      route: input.route,
    });
    await client.query("COMMIT");
    res.json({ ticket: updated.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  } finally {
    client.release();
  }
});

const dist = join(root, "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(
    `claims-assistant: http://127.0.0.1:${port} (decision: ${getDecisionProvider().name}, reply: ${getReplyProvider().name})`,
  );
});
