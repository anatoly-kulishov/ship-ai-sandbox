import { parseDecision, applyConfidenceGuard, type Decision } from "./schema.js";

export type TicketForModel = {
  id: number;
  subject: string;
  body: string;
  customer: string;
};

export type DecisionProvider = {
  name: string;
  decide(ticket: TicketForModel): Promise<Decision>;
};

const DECISION_PROMPT = `You make typed decisions for a support ticket. Return only JSON:
{
  "category": "billing" | "delivery" | "technical" | "other",
  "priority": "low" | "normal" | "high",
  "status": "new" | "in_progress" | "waiting_customer" | "closed",
  "route": "operator" | "senior" | "refuse",
  "confidence": number from 0 to 1
}
Rules:
- category billing: charges, subscriptions, refunds, invoices.
- category delivery: shipping, courier, tracking, order arrival.
- category technical: login, errors, app bugs.
- category other: sales questions, documents, anything not matching.
- route refuse: request is abusive, illegal, or asks for something outside support.
- route senior: ambiguous or incomplete request, or confidence below 0.7.
- Do not write a reply. Only the JSON.`;

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("Модель решения вернула не JSON");
  }
}

export function createFakeDecisionProvider(): DecisionProvider {
  return {
    name: "fake",
    async decide(ticket) {
      const text = `${ticket.subject} ${ticket.body}`.toLowerCase();
      const category = text.includes("доставк") || text.includes("курьер")
        ? "delivery"
        : text.includes("списан") || text.includes("оплат")
          ? "billing"
          : text.includes("ошибк") || text.includes("вход")
            ? "technical"
            : "other";
      const confident = category !== "other";
      return parseDecision({
        category,
        priority: category === "billing" ? "high" : "normal",
        status: category === "other" ? "waiting_customer" : "in_progress",
        route: confident ? "operator" : "senior",
        confidence: confident ? 0.92 : 0.48,
      });
    },
  };
}

export function createJevLocalProvider(): DecisionProvider {
  const baseUrl = (process.env.JEV_BASE_URL ?? "http://127.0.0.1:8081/v1").replace(/\/$/, "");
  const apiKey = process.env.JEV_API_KEY ?? "local";
  const model = process.env.JEV_MODEL ?? "jev-9b";
  const timeoutMs = Number(process.env.JEV_TIMEOUT_MS ?? 120000);
  const minConfidence = Number(process.env.DECISION_MIN_CONFIDENCE ?? 0.7);

  return {
    name: "jev_local",
    async decide(ticket) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            temperature: 0,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: DECISION_PROMPT },
              {
                role: "user",
                content: `Ticket #${ticket.id}\nCustomer: ${ticket.customer}\nSubject: ${ticket.subject}\nBody: ${ticket.body}`,
              },
            ],
          }),
        });
        if (!response.ok) {
          throw new Error(`JEV HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
        }
        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content;
        if (!content) throw new Error("JEV вернул пустой ответ");
        return applyConfidenceGuard(parseDecision(extractJson(content)), minConfidence);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function getDecisionProvider(): DecisionProvider {
  const kind = (process.env.DECISION_PROVIDER ?? "jev_local").toLowerCase();
  return kind === "fake" ? createFakeDecisionProvider() : createJevLocalProvider();
}
