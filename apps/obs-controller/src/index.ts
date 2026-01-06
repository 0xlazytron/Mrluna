import { EventEnvelopeSchema, validatePayload } from "@mrluna/shared";
import { WebSocket } from "ws";

const API_WS_URL = process.env.API_WS_URL ?? "ws://localhost:5055/ws?source=obs-controller";

function connect() {
  const ws = new WebSocket(API_WS_URL);

  ws.on("open", () => {
    console.log(`[obs-controller] connected ${API_WS_URL}`);
  });

  ws.on("close", () => {
    console.log("[obs-controller] disconnected");
    setTimeout(connect, 1000);
  });

  ws.on("error", (err) => {
    console.log("[obs-controller] error", err);
  });

  ws.on("message", (data) => {
    try {
      const raw = JSON.parse(data.toString("utf8"));
      const parsed = EventEnvelopeSchema.safeParse(raw);
      if (!parsed.success) return;

      if (parsed.data.type === "overlay.set") {
        const payload = validatePayload("overlay.set", parsed.data.payload);
        console.log(`[obs-controller] overlay.set ${payload.key}=${payload.value}`);
      }

      if (parsed.data.type === "audio.ready") {
        const payload = validatePayload("audio.ready", parsed.data.payload);
        console.log(`[obs-controller] audio.ready ${payload.audioFile}`);
      }
    } catch {
      return;
    }
  });
}

connect();
