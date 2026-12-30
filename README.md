# MAFIA

Mobile-first Progressive Web App and authoritative Node.js/Socket.IO server that automates the **Godfather** role for in-person Mafia party play (4–20 players).

## Features

- **Authoritative Server & Zero Leaks:** All roles, night actions, votes, and timers run server-side with strict per-player snapshot projection and Zod-validated socket events.
- **Host Spoken Audio Cues:** Plays phase announcements and optional chimes from the host's device (with night ambient audio and speaker-recovery prompts), keeping player phones silent during night turns.
- **Secret Hold-to-Reveal Role Cards:** Press-and-hold peek cards snap shut on release so nearby eyes cannot catch roles.
- **Silent Killer Coordination:** Live tap-consensus grid with 1-tap signal chips (`Police?`, `Doctor?`, `Dangerous`, `Trust me`), unanimous target lock, and final confirmation.
- **Classic & Masked Modes:** Choose whether voted-out Killers are revealed immediately (`CLASSIC`) or all roles remain hidden until game over (`MASKED`), with configurable runoff/full-revote tie handling and Skip always enabled.
- **Spectator & Recovery Flows:** Eliminated players see dedicated spectator screens and can watch the match; reconnects, host auto-pause, and duplicate-tab protection preserve game state without leaking secrets.
- **Solo Demo Mode:** Optional passcode-protected mode that spawns server-side bot players (8–10 total) for solo testing.

## Requirements

- **Node.js** `>= 22.0.0`
- **npm** `>= 10.0.0`

## Quick Start

```bash
npm install
cp .env.example .env # optional; defaults work out of the box
npm run dev
```

| Command | Description |
| --- | --- |
| `npm run dev` | Run server (`:3000`) and Vite client dev server (`:5173`) concurrently |
| `npm run demo` | Run the interactive UI testbench (`:5174`) using live client screens |
| `npm run build` | Build `@mafia/shared`, `@mafia/server`, and `@mafia/client` |
| `npm run build:demo` | Build the static UI testbench into `demo/dist` |
| `npm start` | Start the compiled production server serving the built PWA |
| `npm run typecheck` | Run strict TypeScript checks across all packages and tests |
| `npm test` | Run the Vitest unit and integration suite |
| `npm run test:coverage` | Run tests with V8 coverage reporting |

## Hosting for Game Night (HTTPS)

Phone features like **Screen Wake Lock** (keeping phones awake during night), **Clipboard Copy**, and **PWA install** require **HTTPS**. Over plain local Wi-Fi (`http://192.168.x.x`), browsers silently disable them.

> **Important:** Room state lives in memory — always run **strictly 1 server instance**.

### Option 1: Cloud HTTPS (Recommended — Permanent Link)

Deploy the included [`Dockerfile`](Dockerfile) to any single-instance container host:

- **Fly.io** (uses [`fly.toml`](fly.toml)):
  ```bash
  fly launch --copy-config --no-deploy
  fly deploy
  ```
  *(Set `primary_region` in `fly.toml` to the region nearest your group; `bom` is Mumbai. Keep `min_machines_running = 0` so it sleeps between game nights.)*
- **Render** (uses [`render.yaml`](render.yaml)):
  Connect this repo in Render as a **Blueprint** — it deploys 1 Docker instance with `/health` checks and HTTPS automatically.
- **Railway:**
  Connect this repo, set **Replicas = 1**, expose port `3000`, and generate a public HTTPS domain.

### Option 2: Zero-Account Laptop Hosting (`cloudflared`)

When friends are over and you just want an instant HTTPS link from your laptop:

```bash
# Terminal 1: build and run the production server
npm run build && npm start

# Terminal 2: open a temporary HTTPS tunnel
brew install cloudflared   # macOS (one-time)
cloudflared tunnel --url http://localhost:3000
```

Share the printed `https://*.trycloudflare.com` URL (or let friends scan the **Lobby QR code**). Everyone can join on Wi-Fi or mobile data with full Wake Lock support.

## Docker

```bash
docker build -t mafia .
docker run -p 3000:3000 mafia
```

Pass any runtime configuration from [`.env.example`](.env.example) via `-e` or `--env-file`.

## Environment Configuration

See [`.env.example`](.env.example) for all supported variables, including `HOST`, `PORT`, `LOG_LEVEL`, `ROOM_TTL_MS`, `JANITOR_INTERVAL_MS`, `HOST_DISCONNECT_PAUSE_MS`, `CORS_ORIGIN`, `DEMO_ACCESS_ID` / `DEMO_ACCESS_CODE` (leave blank to disable Solo Demo mode), and optional `TLS_CERT_PATH` / `TLS_KEY_PATH`.

## Repository Layout

```text
mafia/
├── packages/
│   ├── shared/   # Shared types, constants, Zod schemas, and validation rules
│   ├── server/   # Fastify + Socket.IO authoritative game server
│   └── client/   # React 19 + Vite + Tailwind CSS v4 mobile-first PWA
├── demo/         # Interactive UI testbench rendering live client screens
├── tests/
│   ├── fixtures/
│   ├── unit/
│   └── integration/
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   └── SRS.md
├── Dockerfile
└── package.json
```

## Documentation

- [Product Requirements Document (PRD)](docs/PRD.md)
- [System Architecture Document](docs/ARCHITECTURE.md)
- [Software Requirements Specification (SRS)](docs/SRS.md)
