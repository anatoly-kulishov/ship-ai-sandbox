import { z } from "zod";

export const CATEGORIES = ["billing", "delivery", "technical", "other"] as const;
export const PRIORITIES = ["low", "normal", "high"] as const;
export const STATUSES = ["new", "in_progress", "waiting_customer", "closed"] as const;
export const ROUTES = ["operator", "senior", "refuse"] as const;

export const DecisionSchema = z
  .object({
    category: z.enum(CATEGORIES),
    priority: z.enum(PRIORITIES),
    status: z.enum(STATUSES),
    route: z.enum(ROUTES),
    confidence: z.number().min(0).max(1),
  })
  .strict();

export const ReplySchema = z
  .object({
    reply_draft: z.string().min(1).max(2000),
  })
  .strict();

export type Decision = z.infer<typeof DecisionSchema>;
export type Reply = z.infer<typeof ReplySchema>;

export const ManualInputSchema = z.object({
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  status: z.enum(STATUSES),
  route: z.enum(ROUTES),
  reply_draft: z.string().min(1).max(2000),
});

export function parseDecision(raw: unknown): Decision {
  return DecisionSchema.parse(raw);
}

export function parseReply(raw: unknown): Reply {
  return ReplySchema.parse(raw);
}

export function applyConfidenceGuard(decision: Decision, minConfidence: number): Decision {
  if (decision.confidence >= minConfidence || decision.route === "refuse") {
    return decision;
  }
  return { ...decision, route: "senior" };
}
