import { parseReply, type Reply } from "./schema.js";

export type TicketForModel = {
  id: number;
  subject: string;
  body: string;
  customer: string;
};

export type ReplyProvider = {
  name: string;
  generateReply(ticket: TicketForModel, context: { category: string; route: string }): Promise<Reply>;
};

const SYSTEM_PROMPT = `Ты помощник оператора поддержки. По обращению и решению системы напиши только JSON:
{ "reply_draft": "вежливый черновик ответа клиенту на русском, 1-3 предложения" }
Не обещай возврат денег, не придумывай номера заказов и сроки. Если route = refuse, вежливо откажи без объяснения внутренних правил.`;

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("Модель черновика вернула не JSON");
  }
}

export function createLocalReplyProvider(): ReplyProvider {
  const baseUrl = (process.env.LLM_BASE_URL ?? "http://127.0.0.1:8080/v1").replace(/\/$/, "");
  const apiKey = process.env.LLM_API_KEY ?? "local";
  const model = process.env.LLM_MODEL ?? "local";
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS ?? 120000);

  return {
    name: "qwen_local",
    async generateReply(ticket, context) {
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
                content: `Обращение #${ticket.id}\nКлиент: ${ticket.customer}\nТема: ${ticket.subject}\nТекст: ${ticket.body}\nКатегория: ${context.category}\nМаршрут: ${context.route}`,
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
        return parseReply(extractJson(content));
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function createFakeReplyProvider(): ReplyProvider {
  return {
    name: "fake",
    async generateReply(ticket, context) {
      return parseReply({
        reply_draft: `Здравствуйте! Приняли обращение «${ticket.subject}» в работу (${context.category}), вернёмся с ответом.`,
      });
    },
  };
}

export function getReplyProvider(): ReplyProvider {
  const kind = (process.env.LLM_PROVIDER ?? "local").toLowerCase();
  return kind === "fake" ? createFakeReplyProvider() : createLocalReplyProvider();
}
