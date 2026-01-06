import { WebSocket } from "ws";

const API_WS_URL = process.env.API_WS_URL ?? "ws://localhost:5055/ws?source=chat-ingest";
const PLATFORM = process.env.CHAT_PLATFORM === "kick" ? "kick" : "youtube";

function connect() {
  const ws = new WebSocket(API_WS_URL);

  ws.on("open", () => {
    console.log(`[chat-ingest] connected ${API_WS_URL}`);
    console.log("[chat-ingest] type chat lines in this terminal and press enter");
  });

  ws.on("close", () => {
    console.log("[chat-ingest] disconnected");
    setTimeout(connect, 1000);
  });

  ws.on("error", (err) => {
    console.log("[chat-ingest] error", err);
  });

  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    const text = String(chunk);
    const lines = text.split(/\r?\n/).map((l: string) => l.trim());
    for (const line of lines) {
      if (line === "") continue;
      ws.send(
        JSON.stringify({
          type: "chat.message",
          payload: { platform: PLATFORM, username: "viewer", text: line }
        })
      );
    }
  });
}

connect();
