import cors from "@fastify/cors";
import { IncomingEventSchema, PlatformSchema, type Platform, validatePayload } from "@mrluna/shared";
import fastify from "fastify";
import { mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { fetchMrLunaCasinoGames } from "./gameCatalog.js";

type StreamState = {
  gameName?: string;
  bet?: number;
  currency?: string;
  panicMuteEnabled: boolean;
  activePromo?: { type: string; payload?: Record<string, unknown>; startedAt?: string };
};

const PORT = Number(process.env.PORT ?? 5055);
const HOST = process.env.HOST ?? "0.0.0.0";

const app = fastify({ logger: true });
await app.register(cors, { origin: true });

const state: StreamState = { panicMuteEnabled: false };
const recentEvents: unknown[] = [];

const dataDir = join(process.cwd(), "data");
await mkdir(dataDir, { recursive: true });
const eventsLogPath = join(dataDir, "events.ndjson");
const logHandle = await open(eventsLogPath, "a");

let gamesCache: { fetchedAt: string; source: string; items: any[] } | null = null;
let gamesCacheUpdatedAt = 0;
const GAMES_CACHE_TTL_MS = Number(process.env.GAMES_CACHE_TTL_MS ?? 5 * 60 * 1000);

function nowIso() {
  return new Date().toISOString();
}

function pushRecent(event: unknown) {
  recentEvents.push(event);
  while (recentEvents.length > 50) recentEvents.shift();
}

async function appendEvent(event: unknown) {
  await logHandle.appendFile(`${JSON.stringify(event)}\n`, "utf8");
}

function applyToState(type: string, payload: any) {
  if (type === "game.state.update") {
    if (typeof payload.gameName === "string" && payload.gameName.length > 0) state.gameName = payload.gameName;
    if (typeof payload.bet === "number") state.bet = payload.bet;
    if (typeof payload.currency === "string" && payload.currency.length > 0) state.currency = payload.currency;
  }
  if (type === "operator.panicMute") {
    state.panicMuteEnabled = Boolean(payload.enabled);
  }
  if (type === "promo.trigger") {
    state.activePromo = { type: String(payload.type), payload: payload.payload, startedAt: nowIso() };
  }
}

const wss = new WebSocketServer({ server: app.server, path: "/ws" });
const sockets = new Set<WebSocket>();

function broadcast(obj: unknown) {
  const msg = JSON.stringify(obj);
  for (const ws of sockets) {
    if (ws.readyState === ws.OPEN) ws.send(msg);
  }
}

async function ingest(source: Platform, incoming: unknown) {
  const parsed = IncomingEventSchema.parse(incoming);
  const payload = validatePayload(parsed.type, parsed.payload);
  const envelope = {
    id: randomUUID(),
    type: parsed.type,
    ts: nowIso(),
    source,
    payload
  };
  applyToState(envelope.type, envelope.payload);
  pushRecent(envelope);
  await appendEvent(envelope);
  broadcast(envelope);
  return envelope;
}

app.get("/health", async () => ({ ok: true }));

app.get("/games", async (req, reply) => {
  const now = Date.now();
  if (!gamesCache || now - gamesCacheUpdatedAt > GAMES_CACHE_TTL_MS) {
    try {
      const res = await fetchMrLunaCasinoGames();
      gamesCache = res;
      gamesCacheUpdatedAt = now;
    } catch (err) {
      req.log.warn({ err }, "games_fetch_failed");
      gamesCache = { fetchedAt: nowIso(), source: "error", items: [] };
      gamesCacheUpdatedAt = now;
    }
  }
  return reply.send(gamesCache);
});

app.post("/games/refresh", async (req, reply) => {
  try {
    const res = await fetchMrLunaCasinoGames();
    gamesCache = res;
    gamesCacheUpdatedAt = Date.now();
    return reply.code(200).send(gamesCache);
  } catch (err) {
    req.log.warn({ err }, "games_refresh_failed");
    return reply.code(502).send({ error: "games_refresh_failed" });
  }
});

app.get("/overlay/promo", async (_req, reply) => {
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Mr. Luna Promo Overlay</title>
    <style>
      html, body { width: 100%; height: 100%; margin: 0; background: transparent; overflow: hidden; }
      .wrap { position: absolute; left: 24px; bottom: 24px; width: 720px; }
      .banner { display: none; padding: 14px 16px; border-radius: 14px; background: rgba(0,0,0,0.65); color: #fff; font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial; }
      .banner.show { display: block; }
      .title { font-size: 22px; font-weight: 800; letter-spacing: 0.01em; }
      .sub { margin-top: 6px; font-size: 14px; opacity: 0.9; }
      img { margin-top: 10px; width: 100%; border-radius: 12px; display: none; }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div id="banner" class="banner">
        <div id="title" class="title"></div>
        <div id="sub" class="sub"></div>
        <img id="img" />
      </div>
    </div>
    <script>
      const bannerEl = document.getElementById("banner");
      const titleEl = document.getElementById("title");
      const subEl = document.getElementById("sub");
      const imgEl = document.getElementById("img");
      let hideTimer = null;

      function showBanner(payload, ttlMs) {
        if (hideTimer) clearTimeout(hideTimer);
        titleEl.textContent = payload && payload.title ? String(payload.title) : "Promo";
        subEl.textContent = payload && payload.subtitle ? String(payload.subtitle) : "";
        const img = payload && payload.imageUrl ? String(payload.imageUrl) : "";
        if (img) { imgEl.src = img; imgEl.style.display = "block"; } else { imgEl.style.display = "none"; imgEl.src = ""; }
        bannerEl.classList.add("show");
        const ttl = Number(ttlMs) > 0 ? Number(ttlMs) : 10000;
        hideTimer = setTimeout(() => bannerEl.classList.remove("show"), ttl);
      }

      const proto = location.protocol === "https:" ? "wss" : "ws";
      const wsUrl = proto + "://" + location.host + "/ws?source=system";
      const ws = new WebSocket(wsUrl);
      ws.addEventListener("message", (evt) => {
        try {
          const e = JSON.parse(String(evt.data));
          if (!e || e.type !== "overlay.set") return;
          const p = e.payload || {};
          if (p.key !== "promo.banner") return;
          const valueStr = typeof p.value === "string" ? p.value : "";
          let payload = null;
          try { payload = JSON.parse(valueStr); } catch { payload = { title: valueStr }; }
          showBanner(payload, p.ttlMs);
        } catch {}
      });
    </script>
  </body>
</html>`;
  return reply.type("text/html").send(html);
});

app.post("/events", async (req, reply) => {
  try {
    const envelope = await ingest("operator", req.body);
    return reply.code(201).send(envelope);
  } catch (err) {
    req.log.warn({ err }, "invalid event");
    return reply.code(400).send({ error: "invalid_event" });
  }
});

wss.on("connection", (ws, req) => {
  const url = new URL(req.url ?? "", "http://localhost");
  const sourceParam = url.searchParams.get("source") ?? "";
  const source: Platform = PlatformSchema.safeParse(sourceParam).success ? (sourceParam as Platform) : "operator";

  sockets.add(ws);
  ws.send(
    JSON.stringify({
      id: randomUUID(),
      type: "system.snapshot",
      ts: nowIso(),
      source: "system",
      payload: { state, recentEvents }
    })
  );

  ws.on("message", async (data) => {
    try {
      const raw = JSON.parse(data.toString("utf8"));
      await ingest(source, raw);
    } catch {
      ws.send(JSON.stringify({ error: "invalid_message" }));
    }
  });

  ws.on("close", () => {
    sockets.delete(ws);
  });
});

await app.listen({ port: PORT, host: HOST });
app.log.info(`api-server listening on http://${HOST}:${PORT}`);

process.on("SIGINT", async () => {
  await logHandle.close();
  process.exit(0);
});
