import { z } from "zod";
import { EventIdSchema, IsoTimestampSchema } from "./ids.js";
import { StreamStateSchema } from "./state.js";

export const PlatformSchema = z.enum([
  "kick",
  "youtube",
  "operator",
  "system",
  "ai-brain",
  "tts-worker",
  "obs-controller",
  "avatar-controller",
  "chat-ingest"
]);
export type Platform = z.infer<typeof PlatformSchema>;

export const PromoTypeSchema = z.enum([
  "weekly",
  "mysterious",
  "cashback",
  "moneyrain",
  "vip"
]);
export type PromoType = z.infer<typeof PromoTypeSchema>;

export const EventTypeSchema = z.enum([
  "chat.message",
  "game.state.update",
  "game.spin",
  "promo.trigger",
  "operator.panicMute",
  "system.snapshot",
  "ai.intent",
  "tts.speak",
  "audio.ready",
  "overlay.set",
  "avatar.emote"
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const ChatMessagePayloadSchema = z.object({
  platform: z.enum(["kick", "youtube"]),
  channelId: z.string().min(1).optional(),
  userId: z.string().min(1).optional(),
  username: z.string().min(1),
  text: z.string().min(1)
});

export const GameStateUpdatePayloadSchema = z.object({
  gameName: z.string().min(1).optional(),
  bet: z.number().nonnegative().optional(),
  currency: z.string().min(1).optional()
});

export const GameSpinPayloadSchema = z.object({
  bet: z.number().nonnegative().optional(),
  outcome: z.enum(["win", "loss"]),
  winAmount: z.number().nonnegative().optional(),
  featureTriggered: z.boolean().optional()
});

export const PromoTriggerPayloadSchema = z.object({
  type: PromoTypeSchema,
  payload: z.record(z.unknown()).optional()
});

export const PanicMutePayloadSchema = z.object({
  enabled: z.boolean()
});

export const SnapshotPayloadSchema = z.object({
  state: StreamStateSchema,
  recentEvents: z.array(z.unknown()).default([])
});

export const AiIntentPayloadSchema = z.object({
  reason: z.string().min(1),
  priority: z.number().int().min(0).max(100),
  state: z.string().min(1)
});

export const TtsSpeakPayloadSchema = z.object({
  text: z.string().min(1),
  voice: z.string().min(1).optional(),
  interruptible: z.boolean().default(true)
});

export const AudioReadyPayloadSchema = z.object({
  text: z.string().min(1),
  audioFile: z.string().min(1),
  mimeType: z.string().min(1).optional()
});

export const OverlaySetPayloadSchema = z.object({
  key: z.string().min(1),
  value: z.string().min(1),
  ttlMs: z.number().int().positive().optional()
});

export const AvatarEmotePayloadSchema = z.object({
  name: z.string().min(1),
  intensity: z.number().min(0).max(1).optional()
});

export const EventEnvelopeSchema = z.object({
  id: EventIdSchema,
  type: EventTypeSchema,
  ts: IsoTimestampSchema,
  source: PlatformSchema,
  payload: z.unknown()
});

export type EventEnvelope = z.infer<typeof EventEnvelopeSchema>;

export const IncomingEventSchema = z
  .object({
    type: EventTypeSchema,
    payload: z.unknown()
  })
  .strict();

export type IncomingEvent = z.infer<typeof IncomingEventSchema>;

export type PayloadByType = {
  "chat.message": z.infer<typeof ChatMessagePayloadSchema>;
  "game.state.update": z.infer<typeof GameStateUpdatePayloadSchema>;
  "game.spin": z.infer<typeof GameSpinPayloadSchema>;
  "promo.trigger": z.infer<typeof PromoTriggerPayloadSchema>;
  "operator.panicMute": z.infer<typeof PanicMutePayloadSchema>;
  "system.snapshot": z.infer<typeof SnapshotPayloadSchema>;
  "ai.intent": z.infer<typeof AiIntentPayloadSchema>;
  "tts.speak": z.infer<typeof TtsSpeakPayloadSchema>;
  "audio.ready": z.infer<typeof AudioReadyPayloadSchema>;
  "overlay.set": z.infer<typeof OverlaySetPayloadSchema>;
  "avatar.emote": z.infer<typeof AvatarEmotePayloadSchema>;
};

export type PayloadFor<T extends EventType> = PayloadByType[T];

export function validatePayload<T extends EventType>(type: T, payload: unknown): PayloadFor<T> {
  switch (type) {
    case "chat.message":
      return ChatMessagePayloadSchema.parse(payload) as PayloadFor<T>;
    case "game.state.update":
      return GameStateUpdatePayloadSchema.parse(payload) as PayloadFor<T>;
    case "game.spin":
      return GameSpinPayloadSchema.parse(payload) as PayloadFor<T>;
    case "promo.trigger":
      return PromoTriggerPayloadSchema.parse(payload) as PayloadFor<T>;
    case "operator.panicMute":
      return PanicMutePayloadSchema.parse(payload) as PayloadFor<T>;
    case "system.snapshot":
      return SnapshotPayloadSchema.parse(payload) as PayloadFor<T>;
    case "ai.intent":
      return AiIntentPayloadSchema.parse(payload) as PayloadFor<T>;
    case "tts.speak":
      return TtsSpeakPayloadSchema.parse(payload) as PayloadFor<T>;
    case "audio.ready":
      return AudioReadyPayloadSchema.parse(payload) as PayloadFor<T>;
    case "overlay.set":
      return OverlaySetPayloadSchema.parse(payload) as PayloadFor<T>;
    case "avatar.emote":
      return AvatarEmotePayloadSchema.parse(payload) as PayloadFor<T>;
    default: {
      const exhaustiveCheck: never = type;
      return exhaustiveCheck;
    }
  }
}
