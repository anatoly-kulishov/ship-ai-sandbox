import { parseProposal, type Proposal } from "./schema.js";

export type TicketForLlm = {
  id: number;
  subject: string;
  body: string;
  customer: string;
};

export type LlmProvider = {
  name: string;
  generateProposal(ticket: TicketForLlm): Promise<Proposal>;
};

const SYSTEM_PROMPT = `Ты помощник оператора поддержки. По обращению верни только JSON без пояснений:
{
  "category": "billing" | "delivery" | "technical" | "other",
  "reply_draft": "вежливый черновик ответа клиенту на русском, 1-3 предложения",
  "crm_change": { "priority": "low" | "normal" | "high", "status": "new" | "in_progress" | "waiting_customer" | "closed" }
}
Не обещай возврат денег и не меняй данные сам. Если данных не хватает, выбери category "other" и status "waiting_customer".`;

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("Модель вернула не JSON");
  }
}

export function createLocalProvider(): LlmProvider {
  const baseUrl = (process.env.LLM_BASE_URL ?? "http://127.0.0.1:8080/v1").replace(/\/$/, "");
  const apiKey = process.env.LLM_API_KEY ?? "local";
  const model = process.env.LLM_MODEL ?? "local";
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS ?? 120000);

  return {
    name: "local",
    async generateProposal(ticket) {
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
              { role: "system", content: SYSTEM_PROMPT },
              {
                role: "user",
                content: `Обращение #${ticket.id}\nКлиент: ${ticket.customer}\nТема: ${ticket.subject}\nТекст: ${ticket.body}`,
              },
            ],
          }),
        });
        if (!response.ok) {
          throw new Error(`LLM HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
        }
        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content;
        if (!content) throw new Error("LLM вернула пустой ответ");
        return parseProposal(extractJson(content));
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function createFakeProvider(): LlmProvider {
  return {
    name: "fake",
    async generateProposal(ticket) {
      const text = `${ticket.subject} ${ticket.body}`.toLowerCase();
      const category = text.includes("доставк")
        ? "delivery"
        : text.includes("списан") || text.includes("оплат")
          ? "billing"
          : text.includes("ошибк") || text.includes("вход")
            ? "technical"
            : "other";
      return parseProposal({
        category,
        reply_draft: `Здравствуйте! Приняли обращение «${ticket.subject}» в работу, уточним детали и вернёмся с ответом.`,
        crm_change: {
          priority: category === "billing" ? "high" : "normal",
          status: category === "other" ? "waiting_customer" : "in_progress",
        },
      });
    },
  };
}

export function getProvider(): LlmProvider {
  const kind = (process.env.LLM_PROVIDER ?? "local").toLowerCase();
  return kind === "fake" ? createFakeProvider() : createLocalProvider();
}
