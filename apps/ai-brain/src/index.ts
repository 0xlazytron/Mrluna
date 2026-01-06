import { EventEnvelopeSchema, type EventEnvelope, type EventType, validatePayload } from "@mrluna/shared";
import { WebSocket } from "ws";

const API_WS_URL = process.env.API_WS_URL ?? "ws://localhost:5055/ws?source=ai-brain";
const MIN_SPEAK_INTERVAL_MS = Number(process.env.MIN_SPEAK_INTERVAL_MS ?? 2200);

type StreamState = {
  gameName?: string;
  bet?: number;
  currency?: string;
  panicMuteEnabled: boolean;
  activePromo?: { type: string; payload?: Record<string, unknown>; startedAt?: string };
};

const state: StreamState = { panicMuteEnabled: false };
let lastSpeakAt = 0;
let lastResponsibleReminderAt = 0;
const RESPONSIBLE_REMINDER_INTERVAL_MS = Number(process.env.RESPONSIBLE_REMINDER_INTERVAL_MS ?? 12 * 60 * 1000);

function canSpeak() {
  if (state.panicMuteEnabled) return false;
  return Date.now() - lastSpeakAt >= MIN_SPEAK_INTERVAL_MS;
}

function rememberSpoke() {
  lastSpeakAt = Date.now();
}

function applyGuardrails(text: string) {
  const lower = text.toLowerCase();
  const banned = [
    "guaranteed",
    "guarantee",
    "can't lose",
    "cannot lose",
    "sure win",
    "sure thing",
    "free money",
    "easy money",
    "100%"
  ];
  const lossChasing = ["chase", "chasing", "double down", "martingale", "get it back", "make it back", "recover losses"];

  for (const term of banned) {
    if (lower.includes(term)) return "No guarantees—let's keep it fun and play responsibly.";
  }
  for (const term of lossChasing) {
    if (lower.includes(term)) return "Let's keep it fun and responsible. Only bet what you can afford.";
  }
  return text;
}

function maybeAppendResponsibleReminder(intentReason: string, sayText: string) {
  const now = Date.now();
  if (intentReason === "big_win") return sayText;
  if (now - lastResponsibleReminderAt < RESPONSIBLE_REMINDER_INTERVAL_MS) return sayText;
  lastResponsibleReminderAt = now;
  return `${sayText} Remember: play responsibly.`;
}

function applyToState(type: EventType, payload: any) {
  if (type === "system.snapshot") {
    const s = (payload as any)?.state;
    if (s && typeof s === "object") {
      if (typeof s.gameName === "string") state.gameName = s.gameName;
      if (typeof s.bet === "number") state.bet = s.bet;
      if (typeof s.currency === "string") state.currency = s.currency;
      if (typeof s.panicMuteEnabled === "boolean") state.panicMuteEnabled = s.panicMuteEnabled;
      if (typeof (s as any).activePromo === "object" && (s as any).activePromo) state.activePromo = (s as any).activePromo;
    }
    return;
  }
  if (type === "game.state.update") {
    if (typeof payload.gameName === "string" && payload.gameName.length > 0) state.gameName = payload.gameName;
    if (typeof payload.bet === "number") state.bet = payload.bet;
    if (typeof payload.currency === "string" && payload.currency.length > 0) state.currency = payload.currency;
  }
  if (type === "operator.panicMute") {
    state.panicMuteEnabled = Boolean(payload.enabled);
  }
  if (type === "promo.trigger") {
    state.activePromo = { type: String(payload.type), payload: payload.payload, startedAt: new Date().toISOString() };
  }
}

function formatMoney(amount: number | undefined, currency: string | undefined) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "";
  const curr = currency ?? "USD";
  return `${amount.toFixed(2)} ${curr}`;
}

function mapEmote(intentReason: string, payload: any): string | undefined {
  if (intentReason === "big_win") return "big_win";
  if (intentReason === "win") return "win";
  if (intentReason === "feature_triggered") return "feature";
  if (intentReason === "promo") {
    const t = typeof payload?.type === "string" ? payload.type : "";
    if (t === "weekly") return "promo_weekly";
    if (t === "mysterious") return "promo_mysterious";
    if (t === "cashback") return "promo_cashback";
    if (t === "moneyrain") return "promo_moneyrain";
    if (t === "vip") return "promo_vip";
    return "promo";
  }
  if (intentReason === "ad_banner") return "promo";
  if (intentReason === "chat_question") return "talk";
  return undefined;
}

function decide(envelope: EventEnvelope): { intentReason: string; sayText?: string; emote?: string; overlay?: string } | null {
  if (envelope.type === "game.spin") {
    const p = envelope.payload as any;
    if (p.outcome === "win") {
      const winAmount = typeof p.winAmount === "number" ? p.winAmount : undefined;
      const bigWin = typeof winAmount === "number" && winAmount >= 250;
      if (bigWin) {
        return {
          intentReason: "big_win",
          sayText: `That is a massive hit${state.gameName ? ` on ${state.gameName}` : ""}! ${formatMoney(winAmount, state.currency)}.`,
          emote: mapEmote("big_win", p),
          overlay: `BIG WIN: ${formatMoney(winAmount, state.currency)}`
        };
      }
      return {
        intentReason: "win",
        sayText: `Nice. We got a win${winAmount ? `: ${formatMoney(winAmount, state.currency)}` : ""}.`,
        emote: mapEmote("win", p)
      };
    }
    if (p.featureTriggered) {
      return {
        intentReason: "feature_triggered",
        sayText: "Feature triggered. Let's see what this bonus wants to do.",
        emote: mapEmote("feature_triggered", p)
      };
    }
    return null;
  }

  if (envelope.type === "promo.trigger") {
    const p = envelope.payload as any;
    const promoType = String(p.type);
    return {
      intentReason: "promo",
      sayText: `Quick reminder: ${promoType} promo is active. Check the details in the overlay.`,
      overlay: `PROMO: ${promoType.toUpperCase()}`,
      emote: mapEmote("promo", p)
    };
  }

  if (envelope.type === "overlay.set") {
    const p = envelope.payload as any;
    if (p && p.key === "promo.banner" && envelope.source === "operator") {
      return {
        intentReason: "ad_banner",
        sayText: "Promo banner is live on stream. Check the overlay for details.",
        emote: mapEmote("ad_banner", p)
      };
    }
    return null;
  }

  if (envelope.type === "chat.message") {
    const p = envelope.payload as any;
    const text = String(p.text ?? "");
    if (text.includes("?")) {
      return {
        intentReason: "chat_question",
        sayText: "I see the question. Keep it coming—I'll answer what I can while we play.",
        emote: mapEmote("chat_question", p)
      };
    }
    return null;
  }

  return null;
}

function safeSend(ws: WebSocket, type: EventType, payload: unknown) {
  ws.send(JSON.stringify({ type, payload }));
}

function onEvent(ws: WebSocket, envelope: EventEnvelope) {
  const typedPayload = validatePayload(envelope.type, envelope.payload);
  applyToState(envelope.type, typedPayload as any);

  if (!canSpeak()) return;
  const decision = decide({ ...envelope, payload: typedPayload });
  if (!decision?.sayText) return;

  const sayText = applyGuardrails(maybeAppendResponsibleReminder(decision.intentReason, decision.sayText));
  safeSend(ws, "ai.intent", { reason: decision.intentReason, priority: 50, state: "commentary" });
  if (decision.overlay) safeSend(ws, "overlay.set", { key: "banner", value: decision.overlay, ttlMs: 10_000 });
  if (decision.emote) safeSend(ws, "avatar.emote", { name: decision.emote, intensity: 0.8 });
  safeSend(ws, "tts.speak", { text: sayText, interruptible: true });
  rememberSpoke();
}

function connect() {
  const ws = new WebSocket(API_WS_URL);

  ws.on("open", () => {
    console.log(`[ai-brain] connected ${API_WS_URL}`);
  });

  ws.on("close", () => {
    console.log("[ai-brain] disconnected");
    setTimeout(connect, 1000);
  });

  ws.on("error", (err) => {
    console.log("[ai-brain] error", err);
  });

  ws.on("message", (data) => {
    try {
      const raw = JSON.parse(data.toString("utf8"));
      const parsed = EventEnvelopeSchema.safeParse(raw);
      if (!parsed.success) return;
      onEvent(ws, parsed.data);
    } catch {
      return;
    }
  });
}

connect();
