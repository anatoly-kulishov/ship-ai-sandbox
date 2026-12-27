import test from "node:test";
import assert from "node:assert/strict";
import { parseProposal } from "../server/schema.js";
import { createFakeProvider } from "../server/llm.js";

test("schema accepts valid proposal", () => {
  const proposal = parseProposal({
    category: "billing",
    reply_draft: "Здравствуйте! Проверим списание.",
    crm_change: { priority: "high", status: "in_progress" },
  });
  assert.equal(proposal.category, "billing");
});

test("schema rejects unknown category and extra CRM fields", () => {
  assert.throws(() =>
    parseProposal({
      category: "refund",
      reply_draft: "Вернём деньги",
      crm_change: { priority: "high", status: "closed", amount: 990 },
    }),
  );
});

test("fake provider returns valid proposal", async () => {
  const provider = createFakeProvider();
  const proposal = await provider.generateProposal({
    id: 1,
    subject: "Курьер не привёз заказ",
    body: "Доставка задерживается",
    customer: "Иван",
  });
  assert.equal(proposal.category, "delivery");
  assert.ok(proposal.reply_draft.length > 0);
});
