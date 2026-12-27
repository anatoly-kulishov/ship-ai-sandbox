import { z } from "zod";

export const CATEGORIES = ["billing", "delivery", "technical", "other"] as const;
export const PRIORITIES = ["low", "normal", "high"] as const;
export const STATUSES = ["new", "in_progress", "waiting_customer", "closed"] as const;

export const TicketSchema = z.object({
  id: z.number().int().positive(),
  subject: z.string(),
  body: z.string(),
  customer: z.string(),
  category: z.string().nullable(),
  status: z.string(),
  priority: z.string(),
});

export const ProposalSchema = z.object({
  category: z.enum(CATEGORIES),
  reply_draft: z.string().min(1).max(2000),
  crm_change: z
    .object({
      priority: z.enum(PRIORITIES),
      status: z.enum(STATUSES),
    })
    .strict(),
});

export type Proposal = z.infer<typeof ProposalSchema>;

export const ManualInputSchema = z.object({
  category: z.enum(CATEGORIES),
  reply_draft: z.string().min(1).max(2000),
  crm_change: z.object({
    priority: z.enum(PRIORITIES),
    status: z.enum(STATUSES),
  }),
});

export function parseProposal(raw: unknown): Proposal {
  return ProposalSchema.parse(raw);
}
