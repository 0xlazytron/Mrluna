/* eslint-disable @typescript-eslint/no-explicit-any */
import { EventEnvelopeSchema, type EventEnvelope, type PromoType } from "@mrluna/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

type GameItem = {
  id: string;
  name: string;
  url: string;
  provider?: string;
};

type GamesResponse = {
  items: GameItem[];
  fetchedAt: string;
  source: string;
};

function App() {
  const apiHttpUrl = useMemo(() => import.meta.env.VITE_API_HTTP_URL ?? "http://localhost:5055", []);
  const apiWsUrl = useMemo(() => import.meta.env.VITE_API_WS_URL ?? "ws://localhost:5055/ws", []);

  const [connected, setConnected] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const [events, setEvents] = useState<EventEnvelope[]>([]);
  const [gameName, setGameName] = useState("");
  const [bet, setBet] = useState<string>("");
  const [currency, setCurrency] = useState("USD");

  const [spinOutcome, setSpinOutcome] = useState<"win" | "loss">("loss");
  const [spinWinAmount, setSpinWinAmount] = useState<string>("");
  const [spinFeatureTriggered, setSpinFeatureTriggered] = useState(false);
  const [panicMuteEnabled, setPanicMuteEnabled] = useState(false);
  const [chatUsername, setChatUsername] = useState("viewer");
  const [chatText, setChatText] = useState("");
  const [games, setGames] = useState<GamesResponse | null>(null);
  const [gamesFilter, setGamesFilter] = useState("");
  const [bannerTtlMs, setBannerTtlMs] = useState<string>("10000");

  function addEvent(envelope: EventEnvelope) {
    setEvents((prev) => {
      const next = [envelope, ...prev];
      return next.slice(0, 200);
    });
  }

  async function fetchGames(path: string) {
    const res = await fetch(`${apiHttpUrl}${path}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as unknown;
    if (!data || typeof data !== "object") throw new Error("invalid_games_response");
    const anyData: any = data;
    const items = Array.isArray(anyData.items) ? (anyData.items as GameItem[]) : [];
    setGames({
      items,
      fetchedAt: typeof anyData.fetchedAt === "string" ? anyData.fetchedAt : new Date().toISOString(),
      source: typeof anyData.source === "string" ? anyData.source : "unknown"
    });
  }

  async function sendEvent(type: EventEnvelope["type"], payload: unknown) {
    const msg = JSON.stringify({ type, payload });
    const ws = wsRef.current;

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
      return;
    }

    const res = await fetch(`${apiHttpUrl}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: msg
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
  }

  useEffect(() => {
    const ws = new WebSocket(apiWsUrl);
    wsRef.current = ws;

    ws.addEventListener("open", () => {
      setConnected(true);
      setLastError(null);
    });

    ws.addEventListener("close", () => {
      setConnected(false);
    });

    ws.addEventListener("error", () => {
      setLastError("websocket_error");
    });

    ws.addEventListener("message", (evt) => {
      try {
        const raw = JSON.parse(String(evt.data));
        const parsed = EventEnvelopeSchema.safeParse(raw);
        if (!parsed.success) return;

        const envelope = parsed.data;
        if (envelope.type === "system.snapshot") {
          const payloadAny = envelope.payload as any;
          const snapshotEvents = Array.isArray(payloadAny?.recentEvents) ? payloadAny.recentEvents : [];

          const parsedEvents: EventEnvelope[] = [];
          for (const e of snapshotEvents) {
            const res = EventEnvelopeSchema.safeParse(e);
            if (res.success) parsedEvents.push(res.data);
          }
          setEvents(parsedEvents.reverse());
          const s = payloadAny?.state;
          if (s && typeof s === "object") {
            if (typeof s.gameName === "string") setGameName(s.gameName);
            if (typeof s.bet === "number") setBet(String(s.bet));
            if (typeof s.currency === "string") setCurrency(s.currency);
            if (typeof s.panicMuteEnabled === "boolean") setPanicMuteEnabled(s.panicMuteEnabled);
          }
          return;
        }

        addEvent(envelope);
      } catch {
        setLastError("invalid_message");
      }
    });

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [apiWsUrl]);

  useEffect(() => {
    void (async () => {
      try {
        await fetchGames("/games");
      } catch {
        return;
      }
    })();
  }, [apiHttpUrl]);

  async function onUpdateGameState() {
    setLastError(null);
    const betNumber = bet.trim() === "" ? undefined : Number(bet);
    const payload: Record<string, unknown> = {};
    if (gameName.trim() !== "") payload.gameName = gameName.trim();
    if (typeof betNumber === "number" && Number.isFinite(betNumber)) payload.bet = betNumber;
    if (currency.trim() !== "") payload.currency = currency.trim().toUpperCase();

    try {
      await sendEvent("game.state.update", payload);
    } catch (err) {
      setLastError(String(err));
    }
  }

  async function onSpin() {
    setLastError(null);
    const betNumber = bet.trim() === "" ? undefined : Number(bet);
    const winAmountNumber = spinWinAmount.trim() === "" ? undefined : Number(spinWinAmount);

    const payload: Record<string, unknown> = {
      outcome: spinOutcome
    };
    if (typeof betNumber === "number" && Number.isFinite(betNumber)) payload.bet = betNumber;
    if (typeof winAmountNumber === "number" && Number.isFinite(winAmountNumber)) payload.winAmount = winAmountNumber;
    payload.featureTriggered = spinFeatureTriggered;

    try {
      await sendEvent("game.spin", payload);
    } catch (err) {
      setLastError(String(err));
    }
  }

  async function onPromo(type: PromoType) {
    setLastError(null);
    try {
      await sendEvent("promo.trigger", { type, payload: {} });
    } catch (err) {
      setLastError(String(err));
    }
  }

  async function onShowPromoType(type: PromoType) {
    setLastError(null);
    const ttl = bannerTtlMs.trim() === "" ? undefined : Number(bannerTtlMs);
    const payloadObj = {
      bannerId: `promo_${type}`,
      title: `Promo: ${type.toUpperCase()}`,
      subtitle: ""
    };
    try {
      await sendEvent("overlay.set", {
        key: "promo.banner",
        value: JSON.stringify(payloadObj),
        ttlMs: typeof ttl === "number" && Number.isFinite(ttl) ? ttl : undefined
      });
    } catch (err) {
      setLastError(String(err));
    }
  }

  async function onTogglePanicMute() {
    setLastError(null);
    const next = !panicMuteEnabled;
    setPanicMuteEnabled(next);
    try {
      await sendEvent("operator.panicMute", { enabled: next });
    } catch (err) {
      setLastError(String(err));
    }
  }

  async function onSendChat() {
    setLastError(null);
    const username = chatUsername.trim() === "" ? "viewer" : chatUsername.trim();
    const text = chatText.trim();
    if (text === "") return;
    setChatText("");
    try {
      await sendEvent("chat.message", { platform: "youtube", username, text });
    } catch (err) {
      setLastError(String(err));
    }
  }

  async function onRefreshGames() {
    setLastError(null);
    try {
      await fetchGames("/games/refresh");
    } catch (err) {
      setLastError(String(err));
    }
  }

  async function onShowPromoBanner(bannerIndex: number) {
    setLastError(null);
    const ttl = bannerTtlMs.trim() === "" ? undefined : Number(bannerTtlMs);
    const payloadObj = {
      bannerId: `banner_${bannerIndex}`,
      title: `Promo Banner ${bannerIndex}`,
      subtitle: ""
    };
    try {
      await sendEvent("overlay.set", {
        key: "promo.banner",
        value: JSON.stringify(payloadObj),
        ttlMs: typeof ttl === "number" && Number.isFinite(ttl) ? ttl : undefined
      });
    } catch (err) {
      setLastError(String(err));
    }
  }

  return (
    <div className="layout">
      <header className="topbar">
        <div className="title">Mr. Luna Operator Panel</div>
        <div className="status">
          <span className={connected ? "pill ok" : "pill bad"}>{connected ? "Connected" : "Disconnected"}</span>
          {lastError ? <span className="pill warn">{lastError}</span> : null}
        </div>
      </header>

      <main className="grid">
        <section className="panel">
          <h2>Stream State</h2>
          <div className="row">
            <label>Game</label>
            <input value={gameName} onChange={(e) => setGameName(e.target.value)} placeholder="Game name" />
          </div>
          <div className="row">
            <label>Bet</label>
            <input value={bet} onChange={(e) => setBet(e.target.value)} placeholder="e.g. 20" inputMode="decimal" />
          </div>
          <div className="row">
            <label>Currency</label>
            <input value={currency} onChange={(e) => setCurrency(e.target.value)} placeholder="USD" />
          </div>
          <div className="actions">
            <button onClick={onUpdateGameState}>Update State</button>
          </div>
        </section>

        <section className="panel">
          <h2>Spin</h2>
          <div className="row">
            <label>Outcome</label>
            <select value={spinOutcome} onChange={(e) => setSpinOutcome(e.target.value as "win" | "loss")}>
              <option value="loss">Loss</option>
              <option value="win">Win</option>
            </select>
          </div>
          <div className="row">
            <label>Win Amount</label>
            <input
              value={spinWinAmount}
              onChange={(e) => setSpinWinAmount(e.target.value)}
              placeholder="e.g. 0 or 250"
              inputMode="decimal"
            />
          </div>
          <div className="row">
            <label>Feature</label>
            <input
              type="checkbox"
              checked={spinFeatureTriggered}
              onChange={(e) => setSpinFeatureTriggered(e.target.checked)}
            />
          </div>
          <div className="actions">
            <button onClick={onSpin}>Send Spin</button>
          </div>
        </section>

        <section className="panel">
          <h2>Promos</h2>
          <div className="row">
            <label>Banner TTL (ms)</label>
            <input value={bannerTtlMs} onChange={(e) => setBannerTtlMs(e.target.value)} placeholder="10000" />
          </div>
          <div className="actions">
            <button onClick={() => onPromo("weekly")}>Weekly</button>
            <button onClick={() => onPromo("mysterious")}>Mysterious</button>
            <button onClick={() => onPromo("cashback")}>Cashback</button>
            <button onClick={() => onPromo("moneyrain")}>Money Rain</button>
            <button onClick={() => onPromo("vip")}>VIP</button>
          </div>
          <div className="actions">
            <button onClick={() => void onShowPromoType("weekly")}>Show Weekly Banner</button>
            <button onClick={() => void onShowPromoType("mysterious")}>Show Mysterious Banner</button>
            <button onClick={() => void onShowPromoType("cashback")}>Show Cashback Banner</button>
            <button onClick={() => void onShowPromoType("moneyrain")}>Show Money Rain Banner</button>
            <button onClick={() => void onShowPromoType("vip")}>Show VIP Banner</button>
          </div>
          <div className="actions">
            {Array.from({ length: 10 }).map((_, idx) => (
              <button key={idx} onClick={() => void onShowPromoBanner(idx + 1)}>
                Show Banner {idx + 1}
              </button>
            ))}
          </div>
        </section>

        <section className="panel">
          <h2>Safety</h2>
          <div className="actions">
            <button className={panicMuteEnabled ? "danger" : ""} onClick={onTogglePanicMute}>
              {panicMuteEnabled ? "Panic Mute: ON" : "Panic Mute: OFF"}
            </button>
          </div>
        </section>

        <section className="panel">
          <h2>Chat (Sim)</h2>
          <div className="row">
            <label>User</label>
            <input value={chatUsername} onChange={(e) => setChatUsername(e.target.value)} placeholder="viewer" />
          </div>
          <div className="row">
            <label>Message</label>
            <input
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Type a chat message..."
              onKeyDown={(e) => {
                if (e.key === "Enter") void onSendChat();
              }}
            />
          </div>
          <div className="actions">
            <button onClick={onSendChat}>Send Chat</button>
          </div>
        </section>

        <section className="panel wide">
          <h2>Games</h2>
          <div className="actions">
            <button onClick={() => void onRefreshGames()}>Refresh List</button>
            <input
              value={gamesFilter}
              onChange={(e) => setGamesFilter(e.target.value)}
              placeholder="Filter games..."
              style={{ flex: 1, minWidth: 220 }}
            />
            {games ? (
              <span className="pill">
                {games.items.length} items • {games.source}
              </span>
            ) : (
              <span className="pill">No games loaded</span>
            )}
          </div>
          <div className="log" style={{ marginTop: 10, maxHeight: 320, overflow: "auto" }}>
            {(games?.items ?? [])
              .filter((g) => {
                const q = gamesFilter.trim().toLowerCase();
                if (!q) return true;
                return g.name.toLowerCase().includes(q) || g.url.toLowerCase().includes(q);
              })
              .slice(0, 200)
              .map((g) => (
                <div key={g.id} className="logRow">
                  <div className="logMeta">
                    <span className="pill">{g.provider ?? "game"}</span>
                    <span>{g.name}</span>
                  </div>
                  <div style={{ padding: 10, display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button
                      onClick={() => {
                        setGameName(g.name);
                        void onUpdateGameState();
                      }}
                    >
                      Set As Current Game
                    </button>
                    <a href={g.url} target="_blank" rel="noreferrer">
                      Open Game
                    </a>
                    <span className="mono" style={{ opacity: 0.8 }}>
                      {g.url}
                    </span>
                  </div>
                </div>
              ))}
          </div>
        </section>

        <section className="panel wide">
          <h2>Event Log</h2>
          <div className="log">
            {events.length === 0 ? <div className="empty">No events yet</div> : null}
            {events.map((e) => (
              <div key={e.id} className="logRow">
                <div className="logMeta">
                  <span className="mono">{e.ts}</span>
                  <span className="pill">{e.type}</span>
                  <span className="pill">{e.source}</span>
                </div>
                <pre className="logPayload">{JSON.stringify(e.payload, null, 2)}</pre>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
