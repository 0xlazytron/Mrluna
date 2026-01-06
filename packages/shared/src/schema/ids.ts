import { z } from "zod";

export const EventIdSchema = z.string().min(1);
export type EventId = z.infer<typeof EventIdSchema>;

export const IsoTimestampSchema = z
  .string()
  .datetime({ offset: true })
  .or(z.string().datetime());
export type IsoTimestamp = z.infer<typeof IsoTimestampSchema>;

