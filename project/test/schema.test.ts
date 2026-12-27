import test from "node:test";
import assert from "node:assert/strict";
import { applyConfidenceGuard, parseDecision, parseReply } from "../server/schema.js";
import { createFakeDecisionProvider } from "../server/decision.js";
import { createFakeReplyProvider } from "../server/llm.js";

test("decision schema accepts valid decision", () => {
  const decision = parseDecision({
    category: "billing",
    priority: "high",
    status: "in_progress",
    route: "operator",
    confidence: 0.91,
  });
  assert.equal(decision.category, "billing");
});

test("decision schema rejects unknown category and out-of-range confidence", () => {
  assert.throws(() =>
    parseDecision({
      category: "refund",
      priority: "high",
      status: "closed",
      route: "operator",
      confidence: 1.5,
    }),
  );
});

test("reply schema accepts only reply_draft", () => {
  assert.deepEqual(parseReply({ reply_draft: "Здравствуйте!" }), { reply_draft: "Здравствуйте!" });
  assert.throws(() => parseReply({ reply_draft: "ок", category: "billing" }));
});

test("low confidence forces senior route, refuse stays refuse", () => {
  const base = {
    category: "other" as const,
    priority: "normal" as const,
    status: "waiting_customer" as const,
    route: "operator" as const,
    confidence: 0.4,
  };
  assert.equal(applyConfidenceGuard(base, 0.7).route, "senior");
  assert.equal(applyConfidenceGuard({ ...base, confidence: 0.9 }, 0.7).route, "operator");
  assert.equal(applyConfidenceGuard({ ...base, route: "refuse" }, 0.7).route, "refuse");
});

test("fake providers return valid decision and reply", async () => {
  const ticket = {
    id: 1,
    subject: "Курьер не привёз заказ",
    body: "Доставка задерживается",
    customer: "Иван",
  };
  const decision = await createFakeDecisionProvider().decide(ticket);
  assert.equal(decision.category, "delivery");
  assert.ok(decision.confidence > 0.7);
  const reply = await createFakeReplyProvider().generateReply(ticket, decision);
  assert.ok(reply.reply_draft.length > 0);
});
