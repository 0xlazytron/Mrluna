import { EventEnvelopeSchema, validatePayload } from "@mrluna/shared";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";

const API_WS_URL = process.env.API_WS_URL ?? "ws://localhost:5055/ws?source=tts-worker";
const OUT_DIR = process.env.TTS_OUT_DIR ?? join(process.cwd(), "data", "audio");

async function ensureOutDir() {
  await mkdir(OUT_DIR, { recursive: true });
}

async function synthesizeStub(text: string) {
  await ensureOutDir();
  const fileName = `${randomUUID()}.txt`;
  const fullPath = join(OUT_DIR, fileName);
  await writeFile(fullPath, text, "utf8");
  return { audioFile: fullPath, mimeType: "text/plain" };
}

function connect() {
  const ws = new WebSocket(API_WS_URL);

  ws.on("open", () => {
    console.log(`[tts-worker] connected ${API_WS_URL}`);
  });

  ws.on("close", () => {
    console.log("[tts-worker] disconnected");
    setTimeout(connect, 1000);
  });

  ws.on("error", (err) => {
    console.log("[tts-worker] error", err);
  });

  ws.on("message", async (data) => {
    try {
      const raw = JSON.parse(data.toString("utf8"));
      const parsed = EventEnvelopeSchema.safeParse(raw);
      if (!parsed.success) return;

      if (parsed.data.type !== "tts.speak") return;
      const payload = validatePayload("tts.speak", parsed.data.payload);
      const text = payload.text;

      const synth = await synthesizeStub(text);
      ws.send(
        JSON.stringify({
          type: "audio.ready",
          payload: { text, audioFile: synth.audioFile, mimeType: synth.mimeType }
        })
      );
    } catch {
      return;
    }
  });
}

connect();
