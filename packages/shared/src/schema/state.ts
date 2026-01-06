import { z } from "zod";

export const StreamStateSchema = z.object({
  gameName: z.string().min(1).optional(),
  bet: z.number().nonnegative().optional(),
  currency: z.string().min(1).optional(),
  panicMuteEnabled: z.boolean().default(false),
  activePromo: z
    .object({
      type: z.enum(["weekly", "mysterious", "cashback", "moneyrain", "vip"]),
      payload: z.record(z.unknown()).optional(),
      startedAt: z.string().datetime({ offset: true }).optional()
    })
    .optional()
});

export type StreamState = z.infer<typeof StreamStateSchema>;

