# AI Casino Streamer (Mr. Luna) — Implementation Guide

This project is a live-stream “AI Host” system for casino streams on Kick + YouTube, where a human operator controls gameplay and the AI reacts to chat + operator-triggered events in near real time (1–3 seconds).

Core rules:

- The host is disclosed as AI/virtual.
- The operator controls all betting/game actions (no autonomous betting).
- The AI must follow compliance guardrails (no guaranteed wins, no loss-chasing encouragement).

## What You’re Building (Simple Mental Model)

Think of the whole system as an “event pipeline”:

1. Events come in (chat messages, operator buttons, promo triggers).
2. A small “brain” chooses what to say next and outputs text + actions (emote, overlay, etc).
3. Text goes to TTS → audio goes to OBS → viewers hear Mr. Luna.
4. Actions go to OBS (overlays) and avatar software (emotes/lip-sync).

## MVP Scope (Build This First)

Build the simplest working version before adding OCR or advanced automation:

- Operator Panel (web) where you enter:
  - current game name
  - bet size
  - result: win/loss amount
  - “feature/bonus triggered” button
  - promo buttons: weekly / mysterious / cashback / moneyrain / vip
  - “panic mute” (stop speaking immediately)
- Chat ingestion:
  - YouTube Live chat (official API)
  - Kick chat (often unofficial; treat as “best effort” integration)
  - Normalize chat to a single format
  - Rate limit + basic spam filter
- AI “brain”:
  - Persona prompt (“Mr. Luna”)
  - State machine / priorities (big win > feature > promo > chat Q&A > small talk)
  - Guardrails + safety checks
- TTS:
  - Generate low-latency audio for the AI text
  - Queue audio, allow interruption for big events / operator mute
- OBS control:
  - Update overlays (lower thirds, promo banners)
  - Trigger alert animations (big win, money rain, VIP rank-up)
- Logging:
  - Log every event + every AI output (text, chosen action, safety decisions)

## Recommended Tech Stack (Beginner-Friendly)

You can do this in Node.js or Python. For a modern web + real-time system, Node.js + TypeScript is a good default.

Backend:

- Node.js + TypeScript
- HTTP API: Fastify (or Express)
- Real-time: WebSockets (ws or Socket.IO)
- Data store:
  - MVP: SQLite (Prisma) or Postgres
  - Real-time state + queues: Redis (recommended)

Frontend (Operator Panel):

- React (Vite)
- WebSocket client for live status

AI:

- LLM API provider (pick one):
  - OpenAI / Anthropic / Gemini (any LLM that supports fast responses)
- Output format:
  - Ask the model to return JSON (“say this”, “set overlay text”, “trigger emote”)
- Safety:
  - Provider moderation endpoint (if available) + your own rule checks

TTS:

- Cloud TTS (fast + realistic):
  - ElevenLabs / Azure TTS / Google TTS
- Local fallback:
  - Piper (offline), but voice quality depends on models

OBS:

- OBS WebSocket plugin (OBS 28+ includes it)
- Control via obs-websocket-js (Node)

Avatar:

- Live2D: VTube Studio (WebSocket API) is a common easiest path
- VRM: use a VRM host that supports VMC protocol / WebSocket control
- Lip-sync:
  - Easiest: route TTS audio to a virtual microphone input that the avatar software uses for lip-sync
  - Bonus: drive visemes directly if your avatar tool supports it

Chat integration:

- YouTube Live Chat: official YouTube Data API (requires OAuth + project)
- Kick chat: integration may require a third-party library or custom websocket client; validate what’s allowed by Kick’s platform policies before shipping

## System Architecture (High Level)

Services (can start as one backend and split later):

- `api-server`
  - REST endpoints for operator actions (or WebSocket messages)
  - emits events into the Event Bus
- `chat-ingest`
  - reads Kick + YouTube chats
  - normalizes messages and emits `chat.message` events
- `ai-brain`
  - consumes events, keeps stream state, decides what to do next
  - outputs `tts.speak` and `action.*` events
- `tts-worker`
  - turns text into audio files/streams
  - emits `audio.ready` events
- `obs-controller`
  - listens for overlay/scene events and calls OBS WebSocket
- `avatar-controller`
  - listens for emote/lip-sync triggers and calls avatar software API

Event Bus (simple choices):

- MVP: WebSocket broadcast from backend (all components connect)
- More robust: Redis pub/sub (or NATS) for event fanout + queues

## Event Types (Example)

Chat:

- `chat.message` `{ platform, channelId, userId, username, text, timestamp }`
- `chat.command` `{ command, args, user, timestamp }`

Operator / gameplay:

- `game.state.update` `{ gameName, bet, currency }`
- `game.spin` `{ bet, outcome: "win"|"loss", winAmount, featureTriggered, timestamp }`
- `promo.trigger` `{ type: "weekly"|"mysterious"|"cashback"|"moneyrain"|"vip", payload, timestamp }`
- `operator.panicMute` `{ enabled, timestamp }`

AI output:

- `ai.intent` `{ reason, priority, state }`
- `tts.speak` `{ text, voice, interruptible, timestamp }`
- `overlay.set` `{ key, value, ttlMs }`
- `avatar.emote` `{ name, intensity }`

## AI Brain Design (Practical + Safe)

Make the AI return structured JSON so your code stays in control.

Inputs to the model:

- Current stream state (current game, last outcome, active promo)
- Recent events (last ~10 events)
- Recent chat messages (last ~20 messages after spam filter)
- Safety rules (guardrails)

Outputs from the model (JSON):

- `sayText`: what to speak
- `priority`: how urgent
- `actions`: list of overlay/emote commands
- `safetyTags`: e.g. `["responsible_gambling_reminder"]`

Guardrails (must enforce in code):

- Block or rewrite any “guaranteed win”, “you will profit”, “chase losses” language.
- Add periodic responsible gambling reminders (timer-based).
- Operator always can mute/override.

## TTS + Audio Routing

Simple approach:

1. `tts-worker` generates an audio file (mp3/wav).
2. OBS plays it via:
   - VLC source, or
   - a “Media Source”, or
   - a virtual audio cable routed into OBS as a microphone input.
3. Avatar software listens to the same audio device for lip-sync.

Key features:

- Speech queue (FIFO)
- Interrupt on:
  - `operator.panicMute`
  - big win event

## OBS Integration (What You Control)

Use OBS WebSocket to:

- Switch scenes (Intro → Gameplay → Big Win)
- Update text sources (lower thirds, game name, bet, promo banner)
- Trigger media sources (alert animations)

## Operator Panel (What You Build)

Pages:

- Stream Dashboard (current game, bet, last win, AI status)
- Controls (spin result buttons, promo triggers, mute, test voice)
- Chat Monitor (normalized chat + command detection)

## Data + Logging (For Debugging & Compliance)

Store:

- event log (append-only)
- AI outputs (text + decisions)
- operator actions (who clicked what, when)

Why:

- reproduce issues
- prove the AI didn’t make prohibited claims

## Implementation Plan (Milestones)

Milestone 1: Event pipeline

- WebSocket server + event schema + logging
- Operator panel emits operator events

Milestone 2: AI brain (text-only)

- LLM prompt + JSON output parsing
- priority + queueing logic
- compliance filtering

Milestone 3: TTS + OBS audio

- TTS worker generates audio
- OBS plays audio reliably
- panic mute works instantly

Milestone 4: Chat ingestion

- YouTube Live chat integration
- Kick chat integration (if feasible)
- command parsing + spam filter

Milestone 5: Avatar control

- emotes on events
- lip-sync via audio routing

Milestone 6: Production hardening

- rate limits, retries, health checks
- better moderation
- persistent DB + backups

## Tools Checklist (What You Install / Configure)

- OBS Studio + OBS WebSocket enabled
- Virtual audio cable (for routing TTS audio to OBS + avatar)
- Avatar software (VTube Studio or VRM host)
- Google Cloud project for YouTube chat API + OAuth consent
- LLM provider API key
- TTS provider API key

## What NOT To Do (Common Pitfalls)

- Don’t let the AI call “spin” or “bet” actions. Operator only.
- Don’t let the model generate raw OBS/Avatar commands without validation.
- Don’t skip logging; it’s essential for debugging and compliance.
- Don’t start with OCR; start with operator input events.
