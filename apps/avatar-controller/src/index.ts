import { EventEnvelopeSchema, validatePayload } from "@mrluna/shared";
import { WebSocket } from "ws";

const API_WS_URL = process.env.API_WS_URL ?? "ws://localhost:5055/ws?source=avatar-controller";

function connect() {
  const ws = new WebSocket(API_WS_URL);

  ws.on("open", () => {
    console.log(`[avatar-controller] connected ${API_WS_URL}`);
  });

  ws.on("close", () => {
    console.log("[avatar-controller] disconnected");
    setTimeout(connect, 1000);
  });

  ws.on("error", (err) => {
    console.log("[avatar-controller] error", err);
  });

  ws.on("message", (data) => {
    try {
      const raw = JSON.parse(data.toString("utf8"));
      const parsed = EventEnvelopeSchema.safeParse(raw);
      if (!parsed.success) return;

      if (parsed.data.type === "avatar.emote") {
        const payload = validatePayload("avatar.emote", parsed.data.payload);
        console.log(`[avatar-controller] avatar.emote ${payload.name}`);
      }
    } catch {
      return;
    }
  });
}

connect();
