# Implementation Blueprint (`implementation.md`)
**MAFIA · Version 1.0 · Single Source of Truth for Engineering & AI Coding Agents**

| Field | Value |
|---|---|
| **Document Version** | 1.0 |
| **Status** | Ready for Execution (Phase 1 → Phase 5) |
| **Last Updated** | 2026-12-28 |
| **Grounded In** | [PRD.md](./PRD.md) (v1.0) · [ARCHITECTURE.md](./ARCHITECTURE.md) (v1.0, Approved) · [srs.md](./srs.md) (v1.0) |

---

## 1. Executive Summary & Spec Alignment

### Project Overview
**MAFIA** is an in-person social deduction party game PWA that completely automates the traditional human Godfather while every player in the room plays with a secret role on their own phone. A single authoritative **Node.js 22 LTS + Fastify + Socket.IO v4** server serves both the compiled **React 19 + TypeScript (strict) + Vite + Tailwind CSS v4 + Zustand + Workbox PWA** bundle and the real-time WebSocket endpoint on one origin, allowing friends to join over mixed **4G/5G mobile data or Wi-Fi** (or an optional zero-internet laptop hotspot via `HOST=0.0.0.0`). Active room state lives exclusively in server RAM (`Map<RoomCode, RoomState>` behind `IRoomStore`, 2h idle TTL) with zero external databases, zero user accounts, and zero-trust allowlist projection (`StateProjector`). All night role phases share a fixed UTC server clock (`5s` wake buffer + `30s` action window) with dead roles never skipped, silent Killer Live Tap-Consensus Grid + 1-Tap Signal Chips, independent multi-Doctor/multi-Police actions, simultaneous dawn resolution, daytime voting with `SKIP` and configurable `RUNOFF`/`FULL_REVOTE` tie handling, and Host-only Bluetooth speaker audio.

### Document Traceability Matrix

| PRD Goal / FR Range | Architecture Component(s) | SRS Requirement IDs |
|---|---|---|
| Room Creation, Self-Join, Presets & Validation (`FR-001`–`FR-009`, `U-05`) | `SessionManager`, `shared/validation.ts`, `LobbyScreen` | `SRS-FR-001`–`008`, `SRS-ERR-010`–`011` |
| Secret Role Assignment & Host Isolation (`FR-010`–`FR-013`) | `roleAssigner.ts`, `StateProjector`, `RoleRevealScreen` | `SRS-FR-009`–`012`, `SRS-NFR-005`–`006` |
| Central Bluetooth Speaker Audio (`FR-014`–`FR-017`, `U-02`) | `AudioCueDispatcher`, `AudioController`, `WakeLockManager` | `SRS-FR-034`–`038`, `SRS-ERR-009`, `SRS-NFR-011` |
| Fixed-Clock Night Engine & Dead-Role Parity (`FR-018`–`FR-021`) | `TimerScheduler`, `GameEngine`, `WakeBufferGate`, `SleepingScreen` | `SRS-FR-013`–`016`, `SRS-CON-007`–`008`, `SRS-ERR-001` |
| Killer Grid + Chips, Multi-Doctor/Police, Dawn (`FR-022`–`FR-027`, `U-01`) | `nightResolver.ts`, `KillerNightScreen`, `DoctorNightScreen`, `PoliceNightScreen` | `SRS-FR-017`–`022`, `SRS-ERR-004`–`006` |
| Day Discussion, Voting, Skip & Tie Handling (`FR-028`–`FR-033`, `U-04`) | `voteResolver.ts`, `winChecker.ts`, `DiscussionScreen`, `VotingScreen` | `SRS-FR-023`–`030`, `SRS-ERR-013`–`015` |
| Summary, Zero Killer History & Replay (`FR-034`–`FR-035`) | `StateProjector.projectGameOverSummary`, `GameOverScreen` | `SRS-FR-031`–`033`, `SRS-NFR-012` |
| Playing Host Controls & Session Recovery (`FR-036`–`FR-037`, `U-03`) | `SocketGateway`, `SessionManager`, `TimerScheduler`, `HostControlsDrawer` | `SRS-FR-039`–`045`, `SRS-ERR-002`–`003`, `007`–`008`, `016`–`018` |
| In-Memory Store, Hardening & Single-Origin PWA | `InMemoryRoomStore`, `RateLimiter`, Fastify + Workbox | `SRS-CON-001`–`012`, `SRS-NFR-001`–`016` |

> [!NOTE] Resolved Spec Conflicts (Synced Across All Docs)
> Cross-referencing `PRD.md`, `ARCHITECTURE.md`, `architecture-essential.md`, and `srs.md` surfaced **7 discrepancies / gaps**. All 7 have been **resolved and synced** across every document (logged in [audit.md](./audit.md)):
>
> 1. **`KillerSignal` enum casing mismatch** (`ARCHITECTURE.md` §5.2 & Flow 2 vs. §6.1 & `srs.md` §8.2): **Resolved:** Standardized strictly on uppercase `'POLICE_Q' | 'DOCTOR_Q' | 'DANGEROUS' | 'TRUST_ME'` on wire/Zod; display labels (`Police?`, `Doctor?`, `Dangerous`, `Trust me`) live purely inside `KillerNightScreen`.
> 2. **`host:end_game` winner literal mismatch** (`ARCHITECTURE.md` §5.2 vs. §6.1 & `srs.md` §3.7/§4.1): **Resolved:** Standardized strictly on `'HOST_ENDED'`.
> 3. **Missing explicit TypeScript definitions for `KillerGridDTO`, `GameOverSummary`, and `AudioCueDTO`:** **Resolved:** Added verbatim definitions to both `ARCHITECTURE.md` §6.1–6.2 and Section 4.2 below.
> 4. **Night action submission during the `5s` Wake Buffer:** **Resolved:** Server accepts valid night actions throughout `phaseStartedAt <= now <= phaseEndsAt`, while advancing strictly at `phaseEndsAt` (zero timing leak, zero errors on fast Ready taps).
> 5. **Missing `ROOM_FULL` error code (`U-05`):** **Resolved:** Added `'ROOM_FULL'` to `ErrorCode` across `ARCHITECTURE.md`, `srs.md`, `architecture-essential.md`, and Section 4.2 below.
> 6. **Unspecified HTTP routes (`GET /health` and SPA fallback):** **Resolved:** Documented `GET /health` → `200 { status: 'ok', uptimeSec, activeRooms }` and Fastify SPA `index.html` fallback across `ARCHITECTURE.md`, `architecture-essential.md`, and `T3.6`.
> 7. **`RoomState.lastAudioCue` vs. `lastAudioSeq`:** **Resolved:** Included both `lastAudioSeq: number` and `lastAudioCue: AudioCueDTO | null` (plus `matchStartedAt`, `pausedByHostDisconnect`, `pausedWakeBufferRemainingMs`) on `RoomState`.

---

## 2. Project Directory & File Structure

```text
mafia/
├── PRD.md                                  # Product Requirements Document (v1.0)
├── ARCHITECTURE.md                         # Full System Architecture Document (v1.0)
├── architecture-essential.md               # Condensed Architecture Summary
├── srs.md                                  # Formal Software Requirements Specification (v1.0)
├── implementation.md                       # This Implementation Blueprint
├── AUDIT_GUIDE.md                          # Reusable Post-Phase Audit Guide
├── audit.md                                # Latest Consistency / Phase Audit Log
├── package.json                            # npm workspaces root (shared, server, client)
├── tsconfig.base.json                      # Shared strict TypeScript config (ES2022)
├── vitest.config.ts                        # Workspace Vitest runner config
├── Dockerfile                              # Multi-stage Node 22 Alpine production container
├── .env.example                            # Safe env template (no secrets)
├── .gitignore
│
├── packages/
│   ├── shared/                             # @mafia/shared — Pure TS contracts & Zod schemas
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts                    # Barrel exports
│   │       ├── types.ts                    # Domain models, DTOs, ErrorCode, AckResponse
│   │       ├── constants.ts                # Defaults, presets (4–12), signals, limits, alphabet
│   │       ├── events.ts                   # Socket.IO event names + typed Client/Server EventMaps
│   │       ├── schemas.ts                  # Zod schemas for every C→S payload & GameConfig
│   │       └── validation.ts               # Pure validateGameConfig() & getSuggestedPreset()
│   │
│   ├── server/                             # @mafia/server — Authoritative Fastify + Socket.IO
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts                    # Entry: buildServer(), listen(), SIGINT/SIGTERM cleanup
│   │       ├── config.ts                   # Zod-validated env loader (PORT, HOST, TTL, TLS, etc.)
│   │       ├── app.ts                      # Fastify instance: Helmet/CSP, /health, static + SPA fallback
│   │       ├── store/
│   │       │   ├── roomStore.ts            # IRoomStore interface
│   │       │   └── inMemoryRoomStore.ts    # Map<RoomCode, RoomState> + idle TTL query
│   │       ├── engine/
│   │       │   ├── roleAssigner.ts         # CSPRNG crypto.randomInt Fisher-Yates role shuffle
│   │       │   ├── nightResolver.ts        # resolveKillerTarget(), resolveNight()
│   │       │   ├── voteResolver.ts         # resolveVotes() (SKIP, RUNOFF, FULL_REVOTE, 2nd tie)
│   │       │   ├── winChecker.ts           # evaluateWinCondition() (City/Mafia parity)
│   │       │   └── gameEngine.ts           # Pure state-machine reducer returning EngineEffects
│   │       ├── projection/
│   │       │   └── stateProjector.ts       # Zero-trust allowlist DTO builders (security choke point)
│   │       ├── services/
│   │       │   ├── sessionManager.ts       # Room codes, 192-bit tokens, superseding, TTL janitor
│   │       │   ├── timerScheduler.ts       # Shared UTC clock, phaseVersion guards, Host auto-pause
│   │       │   └── audioCueDispatcher.ts   # Host-only public cue emitter + seq numbering
│   │       ├── socket/
│   │       │   ├── rateLimiter.ts          # Per-socket token bucket (10/2s Killer, 5/2s others)
│   │       │   └── socketGateway.ts        # Socket.IO wiring, auth/RBAC checks, acks, room channels
│   │       └── utils/
│   │           └── crypto.ts               # generateRoomCode, generateSessionToken, hashToken, verifyToken
│   │
│   └── client/                             # @mafia/client — React 19 + Vite + Tailwind v4 PWA
│       ├── package.json
│       ├── tsconfig.json
│       ├── index.html                      # Dark canvas metadata, viewport, manifest link
│       ├── vite.config.ts                  # Vite + @tailwindcss/vite + vite-plugin-pwa (Workbox)
│       ├── public/
│       │   ├── icons/
│       │   │   ├── icon-192.png
│       │   │   ├── icon-512.png
│       │   │   └── icon-maskable-512.png
│       │   └── audio/                      # 12 precached announcement clips (.mp3)
│       │       ├── night_fall.mp3
│       │       ├── killers_wake.mp3
│       │       ├── killers_sleep.mp3
│       │       ├── doctor_wake.mp3
│       │       ├── doctor_sleep.mp3
│       │       ├── police_wake.mp3
│       │       ├── police_sleep.mp3
│       │       ├── dawn_wake.mp3
│       │       ├── nobody_died.mp3
│       │       ├── city_wins.mp3
│       │       ├── mafia_wins.mp3
│       │       └── chime_soft.mp3
│       └── src/
│           ├── main.tsx                    # React mount + SW registration
│           ├── App.tsx                     # PhaseRouter, reconnect overlay, superseded screen
│           ├── index.css                   # Tailwind v4 @theme dark editorial palette tokens
│           ├── net/
│           │   ├── socketClient.ts         # Singleton Socket.IO client, localStorage token store
│           │   └── clockSync.ts            # Midpoint RTT clockOffsetMs + useCountdown() hook
│           ├── store/
│           │   └── useGameStore.ts         # Zustand store (snapshot, killerGrid, policeResult, prefs)
│           ├── audio/
│           │   ├── audioController.ts      # Clip preload cache, FIFO queue, seq dedup, TTS fallback
│           │   └── wakeLock.ts             # Screen Wake Lock API wrapper w/ visibilitychange re-acquire
│           ├── components/
│           │   ├── Button.tsx              # >=48px accessible touch button variants
│           │   ├── CountdownTimer.tsx      # Readable ring/numeric countdown from phaseEndsAt
│           │   ├── ConnectionBadge.tsx     # Subtle online/reconnecting status indicator
│           │   ├── PlayerCard.tsx          # Selectable player card (icons + labels, non-color cues)
│           │   ├── WakeBufferGate.tsx      # Shared 5s "Ready to Act" unlock gate
│           │   └── HostControlsDrawer.tsx  # Gear icon bottom sheet (zero secrets)
│           └── screens/
│               ├── LandingScreen.tsx       # Create Room / Join Room (+ ?room=CODE prefill)
│               ├── LobbyScreen.tsx         # Code banner, roster, presets, mode/tie/timers, Test Audio
│               ├── RoleRevealScreen.tsx    # Secret role card + fellow Killers + Ready ack
│               ├── SleepingScreen.tsx      # Low-glare neutral dark screen (zero leaks)
│               ├── KillerNightScreen.tsx   # Live Tap-Consensus Grid + 4 Signal Chips + lock view
│               ├── DoctorNightScreen.tsx   # Living players (incl. self) + confirm save
│               ├── PoliceNightScreen.tsx   # Non-self players + confirm + readable private result
│               ├── DayAnnouncementScreen.tsx # Dawn headline honoring GameMode
│               ├── DiscussionScreen.tsx    # Shared timer + living/eliminated roster
│               ├── VotingScreen.tsx        # Candidates + prominent Skip + secret waiting state
│               └── GameOverScreen.tsx      # Full reveal summary (NO killer taps/chips) + Play Again
│
├── scripts/
│   └── generate-placeholder-audio.mjs      # Generates 12 valid tiny placeholder .mp3 files for dev
│
└── tests/
    ├── fixtures/
    │   └── roomFixtures.ts                 # Deterministic 4/6/8/12/20-player room builders
    ├── unit/
    │   ├── validation.test.ts              # Config boundary matrix (4–20 players, roles, timers)
    │   ├── roleAssigner.test.ts            # Exact role multiset & distribution integrity
    │   ├── nightResolver.test.ts           # Unanimity, max-tap, tie=no-kill, multi-Doctor/Police
    │   ├── voteResolver.test.ts            # Skip precedence, Runoff, Full Revote, 2nd tie
    │   ├── winChecker.test.ts              # All City/Mafia parity edge cases
    │   ├── stateProjector.test.ts          # Exhaustive forbidden-key & Host isolation leak tests
    │   ├── cryptoAndRateLimit.test.ts      # Token hash/verify, room code alphabet, token bucket
    │   └── gameEngine.test.ts              # Full state transition matrix + invalid guards
    └── integration/
        ├── fullGame.test.ts                # Simulated 8-player Socket.IO match + Play Again replay
        └── reconnectAndTiming.test.ts      # Fake-timer 5s+30s dead-role, refresh, dupe tab, Host >10s
```

---

## 3. Environment & Infrastructure Setup

### 3.1 Required Runtimes & Tools
- **Node.js:** `>= 22.0.0` (LTS)
- **npm:** `>= 10.0.0` (native workspace support)
- **Docker:** `>= 24.0` (optional, for containerized production deployment)
- **External Infrastructure:** **None.** Per `SRS-CON-002`, MVP requires zero SQL databases, zero Redis instances, and zero third-party auth/cloud services.

### 3.2 Exact Package Dependencies

| Workspace | Dependencies | DevDependencies |
|---|---|---|
| **Root (`package.json`)** | *(none)* | `typescript@^5.7`, `vitest@^3.0`, `@vitest/coverage-v8@^3.0`, `socket.io-client@^4.8` *(for integration tests)* |
| **`packages/shared`** | `zod@^3.24` | `typescript@^5.7` |
| **`packages/server`** | `@mafia/shared`, `fastify@^5.2`, `@fastify/static@^8.0`, `@fastify/helmet@^13.0`, `socket.io@^4.8`, `zod@^3.24` | `@types/node@^22`, `tsx@^4.19`, `typescript@^5.7` |
| **`packages/client`** | `@mafia/shared`, `react@^19.0`, `react-dom@^19.0`, `socket.io-client@^4.8`, `zustand@^5.0`, `lucide-react@^0.475` | `@types/react@^19`, `@types/react-dom@^19`, `@vitejs/plugin-react@^4.3`, `tailwindcss@^4.0`, `@tailwindcss/vite@^4.0`, `vite@^6.1`, `vite-plugin-pwa@^0.21`, `typescript@^5.7` |

*(No other third-party SDKs, ORMs, or cloud adapters are permitted for MVP.)*

### 3.3 Environment Variables (`.env.example`)

```bash
# Server bind address and port
HOST=0.0.0.0
PORT=3000
NODE_ENV=development

# Logging level for Fastify/Pino (fatal | error | warn | info | debug | silent)
LOG_LEVEL=info

# Idle room eviction timeout in milliseconds (default: 2 hours = 7200000)
ROOM_TTL_MS=7200000

# Janitor sweep interval in milliseconds (default: 5 minutes = 300000)
JANITOR_INTERVAL_MS=300000

# Grace period before auto-pausing when Playing Host disconnects (default: 10s)
HOST_DISCONNECT_PAUSE_MS=10000

# Optional CORS allowlist for Vite dev proxy (empty = same-origin only in prod)
CORS_ORIGIN=http://localhost:5173

# Optional local TLS certificate paths (for zero-internet LAN mode with PWA/WakeLock)
TLS_CERT_PATH=
TLS_KEY_PATH=
```

### 3.4 Execution Modes
- **Local Development:** `npm install && npm run dev` (runs server on `:3000` with `tsx watch` and Vite HMR on `:5173` proxying `/socket.io` and `/health` to `:3000`).
- **Production Build & Start:** `npm run build && npm start` (compiles `shared` → `server` → `client/dist`; Fastify serves `packages/client/dist` and Socket.IO on `$PORT`).
- **Optional Zero-Internet Laptop LAN Mode:** Connect laptop + phones to the same router/hotspot, run `npm run build && HOST=0.0.0.0 PORT=3000 npm start`, and open `http://<laptop-lan-ip>:3000`. Note: plain `http://` disables Service Worker precaching and Screen Wake Lock; supply `TLS_CERT_PATH` and `TLS_KEY_PATH` (via `mkcert`) to enable them offline.
- **Container Hosting (Fly.io / Railway / Render):** Single warm container (`512 MB RAM`, `1 shared vCPU`) behind platform HTTPS/WSS termination, exposing port `3000` with health check `GET /health`.

---

## 4. Data Layer & Schema Specifications

Per `SRS-CON-002`, MVP uses an **authoritative in-memory store (`InMemoryRoomStore`)** implementing `IRoomStore`—there are **no SQL tables, no migrations, and no disk persistence**. All entities are plain JSON-serializable TypeScript structures.

### 4.1 Repository Interface & In-Memory Indexes

| Store / Index | Key Type | Value Type | Purpose / Constraint |
|---|---|---|---|
| `rooms` | `RoomCode` (5-char string) | `RoomState` | Primary room map. Idle eviction when `now - room.updatedAt > ROOM_TTL_MS`. |
| `socketIndex` *(in `SessionManager`)* | `socketId` (`string`) | `{ roomCode: string; playerId: string }` | `O(1)` lookup on disconnect and authenticated event dispatch. |
| `player.normalizedName` *(per room)* | `string` (trimmed lowercase) | Uniqueness invariant | Enforced atomically on `room:join` (`NAME_TAKEN`). |
| `room.players` | `playerId` (UUID v4) | `PlayerState` | `O(1)` lookup by ID; `room.playerOrder: string[]` preserves join order. |

```ts
export interface IRoomStore {
  create(room: RoomState): void;
  get(roomCode: string): RoomState | undefined;
  save(room: RoomState): void;
  delete(roomCode: string): boolean;
  listExpired(nowMs: number, ttlMs: number): RoomState[];
  count(): number;
}
```

### 4.2 Exact Authoritative & Projected TypeScript Contracts (`packages/shared/src/types.ts`)

```ts
export type Role = 'KILLER' | 'DOCTOR' | 'POLICE' | 'VILLAGER';
export type Team = 'MAFIA' | 'CITY';
export type GameMode = 'CLASSIC' | 'ROLE_REVEAL' | 'KILLER_REVEAL';
export type TieBreakRule = 'RUNOFF' | 'FULL_REVOTE';
export type KillerSignal = 'POLICE_Q' | 'DOCTOR_Q' | 'DANGEROUS' | 'TRUST_ME';
export type Winner = Team | 'HOST_ENDED';

export type GamePhase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'NIGHT_START'
  | 'KILLER_PHASE'
  | 'DOCTOR_PHASE'
  | 'POLICE_PHASE'
  | 'NIGHT_RESOLUTION'
  | 'DAY_ANNOUNCEMENT'
  | 'DISCUSSION'
  | 'VOTING'
  | 'VOTE_TIE_ROUND'
  | 'VOTE_RESOLUTION'
  | 'GAME_OVER';

export type ErrorCode =
  | 'INVALID_PAYLOAD'
  | 'UNAUTHORIZED'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'NAME_TAKEN'
  | 'GAME_ALREADY_STARTED'
  | 'INVALID_CONFIG'
  | 'WRONG_PHASE'
  | 'PLAYER_DEAD'
  | 'FORBIDDEN_ROLE'
  | 'FORBIDDEN_HOST_ONLY'
  | 'INVALID_TARGET'
  | 'ALREADY_SUBMITTED'
  | 'TIME_EXPIRED'
  | 'RATE_LIMITED';

export type AudioCueId =
  | 'NIGHT_FALL'
  | 'KILLERS_WAKE'
  | 'KILLERS_SLEEP'
  | 'DOCTOR_WAKE'
  | 'DOCTOR_SLEEP'
  | 'POLICE_WAKE'
  | 'POLICE_SLEEP'
  | 'DAWN_WAKE'
  | 'PLAYER_ELIMINATED_NIGHT'
  | 'NOBODY_DIED'
  | 'CITY_WINS'
  | 'MAFIA_WINS'
  | 'CHIME_SOFT';

export interface GameConfig {
  killerCount: number;         // 1..9, and < totalPlayers - killerCount at start
  doctorCount: number;         // 0..10
  policeCount: number;         // 0..10
  gameMode: GameMode;          // default: 'CLASSIC'
  tieBreakRule: TieBreakRule;  // default: 'RUNOFF'
  wakeBufferSec: number;       // 3..15, default: 5
  nightActionSec: number;      // 15..90, default: 30
  discussionSec: number;       // 30..600, default: 180
  votingSec: number;           // 15..180, default: 60
  maxPlayers: number;          // constant cap: 20 (U-05)
}

export interface PlayerState {
  id: string;                  // UUID v4
  displayName: string;         // trimmed, sanitized, 2..20 chars
  normalizedName: string;      // lowercase trimmed
  sessionTokenHash: string;    // SHA-256 hex of 24-byte random base64url token
  isHost: boolean;
  isAlive: boolean;
  isConnected: boolean;
  lastSeenAt: number;
  activeSocketId: string | null;
  role: Role | null;           // server-private until GAME_OVER or reveal mode
  team: Team | null;           // server-private
  roleAcked: boolean;
  eliminatedAtNight: number | null;
  eliminatedAtPhase: 'NIGHT' | 'DAY' | null;
}

export interface KillerSelection {
  targetId: string;
  signal: KillerSignal | null;
  updatedAt: number;
}

export interface ActiveNightState {
  nightNumber: number;
  // Ephemeral: WIPED immediately when KILLER_PHASE ends
  killerSelections: Record<string, KillerSelection>;
  killerLockedTargetId: string | null;
  // Committed at end of KILLER_PHASE for dawn resolution
  resolvedKillerTargetId: string | null;
  // Independent per-actor maps (multi-Doctor / multi-Police)
  doctorSaves: Record<string, string>;      // doctorId -> targetId
  policeChecks: Record<string, string>;     // policeId -> targetId
  policeResults: Record<string, { targetId: string; isKiller: boolean }>;
}

export interface ActiveVoteState {
  round: 1 | 2;
  mode: 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE';
  eligibleCandidateIds: string[];
  allowSkip: true;                          // U-04: always true incl. RUNOFF
  votes: Record<string, string | 'SKIP'>;   // voterId -> targetId | 'SKIP'
  lastTally: Record<string, number> | null;
  tiedPlayerIds: string[];
}

export interface PublicHistoryEntry {
  kind: 'NIGHT_OUTCOME' | 'DAY_VOTE' | 'GAME_END';
  number: number;
  eliminatedPlayerId: string | null;
  eliminatedPlayerName: string | null;
  revealedRole?: Role;
  revealedIsKiller?: boolean;
  voteRound?: 1 | 2;
  voteTally?: Record<string, number>;
}

export interface PrivateNightRecord {
  nightNumber: number;
  killerTargetId: string | null;            // NO killerSelections or signals ever stored
  savedTargetIds: string[];
  wasSaved: boolean;
  policeInvestigations: Array<{
    policeId: string;
    targetId: string;
    isKiller: boolean;
  }>;
}

export interface AudioCueDTO {
  seq: number;
  cueId: AudioCueId;
  fallbackText: string;
  playerName?: string;
  phaseVersion: number;
  timestamp: number;
}

export interface RoomState {
  roomCode: string;
  createdAt: number;
  updatedAt: number;
  matchStartedAt: number | null;
  phase: GamePhase;
  phaseVersion: number;
  roundNumber: number;
  isPaused: boolean;
  pausedByHostDisconnect: boolean;
  pausedRemainingMs: number | null;
  pausedWakeBufferRemainingMs: number | null;
  phaseStartedAt: number | null;
  wakeBufferEndsAt: number | null;
  phaseEndsAt: number | null;
  config: GameConfig;
  players: Record<string, PlayerState>;
  playerOrder: string[];
  night: ActiveNightState | null;
  vote: ActiveVoteState | null;
  publicHistory: PublicHistoryEntry[];
  privateNightHistory: PrivateNightRecord[];
  winner: Winner | null;
  lastAudioSeq: number;
  lastAudioCue: AudioCueDTO | null;
}

export interface PublicPlayerDTO {
  id: string;
  displayName: string;
  isHost: boolean;
  isAlive: boolean;
  isConnected: boolean;
  roleAcked?: boolean;
  revealedRole?: Role;
  revealedIsKiller?: boolean;
}

export interface KillerGridDTO {
  nightNumber: number;
  selections: Record<string, { targetId: string; signal: KillerSignal | null }>;
  isLocked: boolean;
  lockedTargetId: string | null;
}

export interface PoliceResultDTO {
  nightNumber: number;
  targetId: string;
  targetName: string;
  isKiller: boolean;
}

export interface GameOverSummary {
  winner: Winner;
  durationSec: number;
  totalNights: number;
  players: Array<{
    id: string;
    displayName: string;
    role: Role;
    team: Team;
    isAlive: boolean;
    eliminatedAtNight: number | null;
    eliminatedAtPhase: 'NIGHT' | 'DAY' | null;
  }>;
  nightRecords: Array<{
    nightNumber: number;
    killerTargetName: string | null;
    savedTargetNames: string[];
    wasSaved: boolean;
    policeInvestigations: Array<{
      policeName: string;
      targetName: string;
      isKiller: boolean;
    }>;
  }>;
  voteHistory: PublicHistoryEntry[];
  // Strictly NO killerSelections or KillerSignal chips
}

export interface ClientGameSnapshot {
  roomCode: string;
  serverTimeMs: number;
  phase: GamePhase;
  phaseVersion: number;
  roundNumber: number;
  isPaused: boolean;
  pausedByHostDisconnect: boolean;
  phaseStartedAt: number | null;
  wakeBufferEndsAt: number | null;
  phaseEndsAt: number | null;
  config: GameConfig;
  players: PublicPlayerDTO[];
  me: {
    id: string;
    displayName: string;
    isHost: boolean;
    isAlive: boolean;
    role: Role | null;
    team: Team | null;
    fellowKillerIds?: string[];
    hasSubmittedCurrentAction: boolean;
  };
  voteContext: {
    round: 1 | 2;
    mode: 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE';
    eligibleCandidateIds: string[];
    allowSkip: true;
    submittedCount: number;
    totalLivingCount: number;
    revealedTally: Record<string, number> | null;
  } | null;
  publicHistory: PublicHistoryEntry[];
  gameOver: GameOverSummary | null;
}

export type AckResponse<T = undefined> =
  | { ok: true; serverTimeMs: number; data?: T }
  | { ok: false; code: ErrorCode; message: string; serverTimeMs: number };
```

### 4.3 Development Seed / Fixture Data Requirements
- **`tests/fixtures/roomFixtures.ts`:** Pure deterministic builders returning `RoomState` snapshots without Socket.IO:
  - `makeLobbyRoom(playerCount: 4 | 6 | 8 | 12 | 20)` — valid names (`Player1..N`), Host at index `0`.
  - `makeNightRoom(roles: Role[], phase: 'KILLER_PHASE' | 'DOCTOR_PHASE' | 'POLICE_PHASE')` — supports testing 2–3 Killers, 2 Doctors, 2 Police, and dead-Doctor/dead-Police scenarios.
  - `makeVotingRoom(round: 1 | 2, mode, tiedIds?)` — pre-populated voting state for tie/Skip/Runoff tests.
- **Placeholder Audio Assets (`scripts/generate-placeholder-audio.mjs`):** Generates 12 valid tiny silent/soft-tone `.mp3` files under `packages/client/public/audio/` matching the exact filenames in Section 2 so Workbox precaching and `AudioController` work cleanly in local dev prior to replacing them with studio/TTS voice clips.

---

## 5. Phased Implementation Roadmap

Execute phases strictly in order (`Phase 1 → Phase 5`). Do not start a later phase until the current phase's verification commands pass.

### Phase 1: Workspace Foundation, Shared Contracts & In-Memory Store

- [x] **T1.1 Monorepo, Strict TypeScript & Vitest Setup** *(Traces to: `[SRS-CON-012]`, `[SRS-NFR-016]`)*
  - **Target Files:** `package.json`, `tsconfig.base.json`, `vitest.config.ts`, `.gitignore`, `.env.example`, `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/server/package.json`, `packages/server/tsconfig.json`, `packages/client/package.json`, `packages/client/tsconfig.json`
  - **Logic & Behavior:** Configure npm workspaces (`packages/*`). Enable `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `target: 'ES2022'`, `moduleResolution: 'Bundler'` in `tsconfig.base.json`. Add root scripts: `dev`, `build`, `start`, `typecheck`, `test`, `test:coverage`.
  - **Inputs / Outputs / Contracts:** Workspace packages named `@mafia/shared`, `@mafia/server`, `@mafia/client`. Build order: `shared` → `server` → `client`.
  - **Edge Cases & Error Handling:** Ensure `.env` and `node_modules/` and `dist/` are in `.gitignore`. Keep zero unused dependencies.
  - **Verification Criteria:** Run `npm install && npm run typecheck` with exit code `0`.

- [x] **T1.2 Shared Types, Constants & Role Preset Table** *(Traces to: `[SRS-FR-001]`, `[SRS-FR-006]`, `[SRS-FR-007]`, `[SRS-FR-015]`, `[U-04]`, `[U-05]`)*
  - **Target Files:** `packages/shared/src/types.ts`, `packages/shared/src/constants.ts`, `packages/shared/src/index.ts`
  - **Logic & Behavior:** Define all types from Section 4.2 verbatim (resolving conflicts #1–#3, #5, #7). Define constants: `ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'`, `ROOM_CODE_LENGTH = 5`, `MAX_PLAYERS = 20`, `MIN_PLAYERS = 4`, `DEFAULT_GAME_CONFIG`, `ROLE_PRESETS` (exact table for `4..12` players from `srs.md` §3.1.1), `KILLER_SIGNAL_LABELS`, `AUDIO_CLIP_MAP`, `DEFAULT_HOST_DISCONNECT_PAUSE_MS = 10_000`, `DEFAULT_ROOM_TTL_MS = 7_200_000`, `WS_MAX_BUFFER_BYTES = 16_384`, `DAY_ANNOUNCEMENT_MS = 5_000`, `NIGHT_START_MS = 3_000`.
  - **Inputs / Outputs / Contracts:** Pure zero-dependency exports from `@mafia/shared`.
  - **Edge Cases & Error Handling:** Mark `ROLE_PRESETS` and `KILLER_SIGNAL_LABELS` `as const` to prevent runtime mutation.
  - **Verification Criteria:** `npm run build -w @mafia/shared` succeeds with emitted `.d.ts` files and zero warnings.

- [x] **T1.3 Zod Validation Schemas, Typed Event Maps & Config Validator** *(Traces to: `[SRS-CON-012]`, `[SRS-FR-004]`, `[SRS-FR-007]`, `[SRS-FR-008]`, `[srs.md §8.2]`)*
  - **Target Files:** `packages/shared/src/schemas.ts`, `packages/shared/src/events.ts`, `packages/shared/src/validation.ts`, `packages/shared/src/index.ts`
  - **Logic & Behavior:** Implement Zod schemas for every C→S event: `displayName` (strip ASCII control chars, trim, len `2..20`), `roomCode` (uppercase regex `^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}$`), `sessionToken` (`^[A-Za-z0-9_-]{32}$`), `gameConfigPatchSchema` (`killerCount 1..9`, `doctorCount 0..10`, `policeCount 0..10`, `wakeBufferSec 3..15`, `nightActionSec 15..90`, `discussionSec 30..600`, `votingSec 15..180`), `killerSelectSchema` (`targetId` UUID, optional `signal` enum), `targetIdSchema` (UUID), `voteConfirmSchema` (UUID or `'SKIP'`). Export Socket.IO `ClientToServerEvents` and `ServerToClientEvents` maps. Implement `validateGameConfig(totalPlayers, config): { valid: true } | { valid: false; reason: string }` and `getSuggestedPreset(playerCount): { killerCount, doctorCount, policeCount }`.
  - **Inputs / Outputs / Contracts:** `validateGameConfig` checks `4 <= totalPlayers <= 20`, `killerCount >= 1`, `doctorCount >= 0`, `policeCount >= 0`, `killerCount < (totalPlayers - killerCount)`, `killerCount + doctorCount + policeCount <= totalPlayers`.
  - **Edge Cases & Error Handling:** For `playerCount > 12`, `getSuggestedPreset` scales cleanly (e.g., clamp to `12`-player ratio with `killerCount = Math.floor(n / 4)`, keeping `killerCount < n - killerCount`). Strip zero-width/control chars from names before length check.
  - **Verification Criteria:** Run Vitest unit test `validation.test.ts` verifying every valid/invalid boundary (`3, 4, 12, 20, 21`, `K=0`, `K >= N-K`, `K+D+P > N`, duplicate/short/control-char names).

- [x] **T1.4 Crypto Utilities, Env Config & `InMemoryRoomStore`** *(Traces to: `[SRS-CON-002]`, `[SRS-FR-001]`, `[SRS-FR-041]`, `[SRS-FR-045]`, `[SRS-NFR-006]`)*
  - **Target Files:** `packages/server/src/config.ts`, `packages/server/src/utils/crypto.ts`, `packages/server/src/store/roomStore.ts`, `packages/server/src/store/inMemoryRoomStore.ts`
  - **Logic & Behavior:** Implement Zod-validated `loadConfig(env)`. In `crypto.ts`, use `node:crypto`: `generateRoomCode(existingCodes)` (retry loop with `crypto.randomInt`), `generateSessionToken()` (`randomBytes(24).toString('base64url')`), `hashToken(token)` (SHA-256 hex), `verifyToken(token, storedHash)` (`timingSafeEqual` on equal-length Buffers), `normalizeDisplayName(name)` (`name.trim().toLowerCase()`). Implement `InMemoryRoomStore` wrapping `Map<string, RoomState>`.
  - **Inputs / Outputs / Contracts:** `verifyToken` returns `false` on malformed/different-length hashes without throwing `RangeError`. `listExpired(nowMs, ttlMs)` returns rooms where `nowMs - room.updatedAt > ttlMs`.
  - **Edge Cases & Error Handling:** Guard `generateRoomCode` against infinite loop after 100 attempts (throw internal error if saturated). `save(room)` updates `room.updatedAt`.
  - **Verification Criteria:** Unit tests in `cryptoAndRateLimit.test.ts` confirm 32-char tokens, SHA-256 hashing, timing-safe reject on wrong/truncated token, and TTL expiration filtering.

---

### Phase 2: Core Domain Engine, State Machine & Zero-Trust Projection

- [x] **T2.1 Role Assigner & Win Condition Checker** *(Traces to: `[SRS-FR-009]`, `[SRS-FR-030]`)*
  - **Target Files:** `packages/server/src/engine/roleAssigner.ts`, `packages/server/src/engine/winChecker.ts`
  - **Logic & Behavior:** `assignRoles(playerIds, config)` builds the exact multiset (`killerCount` × `KILLER`, `doctorCount` × `DOCTOR`, `policeCount` × `POLICE`, remainder `VILLAGER`), shuffles in-place using Fisher-Yates with `crypto.randomInt(i + 1)`, and returns `Record<playerId, { role: Role; team: Team }>`. `evaluateWinCondition(players)` counts living `KILLER` vs. living non-`KILLER`: returns `'CITY'` if `livingKillers === 0`, `'MAFIA'` if `livingKillers >= livingNonKillers`, else `null`.
  - **Inputs / Outputs / Contracts:** Both functions are pure and side-effect-free.
  - **Edge Cases & Error Handling:** Throw explicit error if `validateGameConfig` fails inside `assignRoles`. Ignore eliminated players (`!isAlive`) in `evaluateWinCondition`.
  - **Verification Criteria:** `roleAssigner.test.ts` (exact multiset counts across 4, 8, 12, 20 players) and `winChecker.test.ts` (all parity cases: `0/5`, `1/2`, `1/1`, `2/3`, `2/2`, `2/5`) pass.

- [x] **T2.2 Night Resolution Engine** *(Traces to: `[SRS-FR-017]`–`[SRS-FR-022]`, `[SRS-ERR-004]`–`006`, `[U-01]`)*
  - **Target Files:** `packages/server/src/engine/nightResolver.ts`
  - **Logic & Behavior:** Implement:
    1. `checkKillerUnanimity(livingKillerIds, selections)`: returns `targetId` iff `livingKillerIds.length > 0`, every living Killer has an entry (disconnected living Killers included per **U-01**), and all entries share the identical `targetId`; else `null`.
    2. `resolveKillerTarget(night)`: returns `killerLockedTargetId` if set; otherwise tallies `killerSelections` by `targetId`, returning the unique strict maximum (`> 0`), else `null` (tie or 0 taps).
    3. `resolveNight(room)`: computes `savedSet = new Set(Object.values(night.doctorSaves))`, `wasSaved`, and `eliminatedPlayerId` (`resolvedKillerTargetId` if non-null and not in `savedSet`). Builds `PrivateNightRecord` (**omitting** `killerSelections` and chips) and `PublicHistoryEntry` obeying `room.config.gameMode`.
  - **Inputs / Outputs / Contracts:** Pure functions returning immutable result structs.
  - **Edge Cases & Error Handling:** Multiple Doctors saving different targets both land in `savedSet`. Self-save and consecutive same-target saves always succeed. Dead Police who investigated earlier in `POLICE_PHASE` retain their entry in `policeInvestigations`.
  - **Verification Criteria:** `nightResolver.test.ts` passes all cases: 1/2/3/4 Killers unanimity, `2 vs 1` max-tap kill, `1 vs 1` tie = no kill, `0` taps = no kill, offline Killer keeps denominator, multi-Doctor overlapping/distinct saves, consecutive save, killed Police keeps check.

- [x] **T2.3 Daytime Vote & Tie Resolver** *(Traces to: `[SRS-FR-025]`–`[SRS-FR-028]`, `[SRS-ERR-014]`, `[SRS-ERR-015]`, `[U-04]`)*
  - **Target Files:** `packages/server/src/engine/voteResolver.ts`
  - **Logic & Behavior:** Implement `resolveVotes(vote: ActiveVoteState): VoteResolution`: tally all entries in `vote.votes` (`targetId` or `'SKIP'`). If empty → `{ outcome: 'NO_ELIMINATION', reason: 'NO_VOTES', tally }`. Find `maxCount` and `leaders`. If `leaders.includes('SKIP')` → `{ outcome: 'NO_ELIMINATION', reason: 'SKIP', tally }`. If `leaders.length === 1` → `{ outcome: 'ELIMINATE', playerId: leaders[0], tally }`. If `vote.round === 1` → `{ outcome: 'TIE_ROUND', tiedPlayerIds: leaders, tally }`. Else → `{ outcome: 'NO_ELIMINATION', reason: 'DOUBLE_TIE', tally }`.
  - **Inputs / Outputs / Contracts:** `createNextTieVote(room, tiedPlayerIds)` builds Round 2 with `allowSkip: true` (**U-04**). If `tieBreakRule === 'RUNOFF'`, `eligibleCandidateIds = tiedPlayerIds`; if `'FULL_REVOTE'`, `eligibleCandidateIds = livingPlayerIds`.
  - **Edge Cases & Error Handling:** Skip tied with a single player (`Alice: 2, Skip: 2`) resolves as `NO_ELIMINATION`. 2-way Runoff (`Alice` vs `Bob`) excludes self-vote on validation while permitting voting for the opponent or `'SKIP'`.
  - **Verification Criteria:** `voteResolver.test.ts` covers single winner, zero votes, Skip wins, Skip ties top, 2-way/3-way tie → `RUNOFF`, `FULL_REVOTE`, and Round 2 double tie = no kill.

- [x] **T2.4 Zero-Trust Allowlist `StateProjector`** *(Traces to: `[SRS-FR-010]`, `[SRS-FR-012]`, `[SRS-FR-031]`, `[SRS-FR-032]`, `[SRS-NFR-005]`, `[srs.md §5.2]`)*
  - **Target Files:** `packages/server/src/projection/stateProjector.ts`
  - **Logic & Behavior:** Implement 4 pure allowlist builders (never use `{ ...room }` or `{ ...player }`):
    1. `projectRoomForPlayer(room, viewerId, serverTimeMs): ClientGameSnapshot` — sets `fellowKillerIds` **only** when `viewer.role === 'KILLER'`. Sets `revealedRole` / `revealedIsKiller` on eliminated players strictly per `config.gameMode` (all revealed only at `GAME_OVER`). Populates `voteContext` with `submittedCount` only (never `votes` map; `revealedTally` only after resolution). Sets `hasSubmittedCurrentAction` accurately per phase.
    2. `projectKillerGrid(room): KillerGridDTO` — strips `updatedAt` and returns only `nightNumber`, `selections` (`{ [killerId]: { targetId, signal } }`), `isLocked`, `lockedTargetId`.
    3. `projectPoliceResult(room, policeId): PoliceResultDTO | null` — returns only that Police's check.
    4. `projectGameOverSummary(room): GameOverSummary` — maps IDs to names; **strictly omits** `killerSelections` and `KillerSignal`.
  - **Inputs / Outputs / Contracts:** Every field explicitly copied by name.
  - **Edge Cases & Error Handling:** Playing Host who is a `VILLAGER` receives identical secret visibility to any non-Host `VILLAGER` (no `fellowKillerIds`, no `killerGrid`, no `policeResult`, no `privateNightHistory` before `GAME_OVER`). Never leak `sessionTokenHash`, `activeSocketId`, or `normalizedName`.
  - **Verification Criteria:** `stateProjector.test.ts` deep-scans JSON output for every viewer class (Host Villager, Killer, Doctor, Police, Dead) and asserts zero forbidden keys/values appear in `LOBBY`, `ROLE_REVEAL`, `KILLER_PHASE`, `DOCTOR_PHASE`, `POLICE_PHASE`, `VOTING`, and `GAME_OVER` (zero tap/chip strings).

- [x] **T2.5 Authoritative `GameEngine` State Machine** *(Traces to: `[SRS-FR-001]`–`033`, `[SRS-FR-039]`, `[SRS-FR-040]`, `[srs.md §4.1]`)*
  - **Target Files:** `packages/server/src/engine/gameEngine.ts`
  - **Logic & Behavior:** Implement pure command/timeout handlers returning `{ room, effects }` where `effects` lists `snapshotAll`, `killerGridBroadcast`, `policeResultTo: { playerId, dto }`, `audioCues: AudioCueDTO[]`, `timerSpec`, `killersLeave: string[]`, `killersJoin: string[]`. Cover all commands: `startGame`, `ackRole`, `killerSelect`, `doctorConfirm`, `policeConfirm`, `voteConfirm`, `advancePhaseOnTimeout`, `pauseGame`, `resumeGame`, `endDiscussionEarly`, `forceAdvance`, `kickPlayer`, `restartToLobby`, `endGame`, `playAgain`. Enforce every RBAC check from `srs.md §5.1`.
  - **Inputs / Outputs / Contracts:** Increment `room.phaseVersion` on every phase change or pause/resume. On exit from `KILLER_PHASE`, commit `resolvedKillerTargetId` and immediately set `night.killerSelections = {}` and `night.killerLockedTargetId = null`. Always schedule full `wakeBufferSec + nightActionSec` for `DOCTOR_PHASE` and `POLICE_PHASE` even with 0 living actors.
  - **Edge Cases & Error Handling:** Early unanimous Killer lock sets `killerLockedTargetId` and emits updated grid, **without** clearing or shortening the phase timer. On `VOTE_RESOLUTION`, trigger early when all living players voted. Reject late actions (`now > phaseEndsAt`) with `TIME_EXPIRED`, duplicate locked actions with `ALREADY_SUBMITTED`, dead actors with `PLAYER_DEAD`, wrong phase with `WRONG_PHASE`, non-Host commands with `FORBIDDEN_HOST_ONLY`. On `DAY_ANNOUNCEMENT`, emit `PLAYER_ELIMINATED_NIGHT` (with `playerName`) or `NOBODY_DIED`.
  - **Verification Criteria:** `gameEngine.test.ts` walks an entire 8-player match from `LOBBY` → `GAME_OVER` → `playAgain` → `LOBBY`, asserting every state transition, error code, fixed night duration, and zero lingering Killer selections after `KILLER_PHASE`.

---

### Phase 3: Server Services, Socket.IO Gateway & Fastify Bootstrap

- [ ] **T3.1 Shared UTC `TimerScheduler` & Host Disconnect Grace Timer** *(Traces to: `[SRS-FR-015]`, `[SRS-FR-040]`, `[SRS-FR-044]`, `[SRS-ERR-007]`, `[SRS-ERR-008]`, `[U-03]`)*
  - **Target Files:** `packages/server/src/services/timerScheduler.ts`
  - **Logic & Behavior:** Maintain `phaseTimers: Map<roomCode, NodeJS.Timeout>` and `hostGraceTimers: Map<roomCode, NodeJS.Timeout>`. Expose `schedule(roomCode, phaseVersion, durationMs, onExpire)`, `cancel(roomCode)`, `scheduleHostDisconnectPause(roomCode, delayMs, onPause)`, `cancelHostDisconnectPause(roomCode)`, and `clearAll()`. In `onExpire`, look up room and no-op if missing, paused, or `room.phaseVersion !== phaseVersion`.
  - **Inputs / Outputs / Contracts:** Accepts injectable `nowFn` / timer factory optional hook for deterministic testing.
  - **Edge Cases & Error Handling:** Always call `clearTimeout` before overwriting an existing handle for the same `roomCode`. Never leak handles on `delete`, `restart`, or graceful shutdown.
  - **Verification Criteria:** Fake-timer test verifies stale `phaseVersion` callbacks no-op, Host reconnect at `9.5s` cancels auto-pause, Host offline at `10.1s` triggers pause.

- [ ] **T3.2 `SessionManager` & Idle Room TTL Janitor** *(Traces to: `[SRS-FR-001]`–`005`, `[SRS-FR-041]`–`043`, `[SRS-FR-045]`, `[SRS-ERR-002]`, `[SRS-ERR-003]`)*
  - **Target Files:** `packages/server/src/services/sessionManager.ts`
  - **Logic & Behavior:** Implement `createRoom`, `joinRoom`, `authenticateReconnect` (returns `{ room, player, supersededSocketId }`), `bindSocket`, `handleDisconnect(socketId)`, `getContextBySocket(socketId)`, `removePlayerFromRoom(roomCode, playerId)`, and `startJanitor(intervalMs, ttlMs, onEvict)` / `stopJanitor()`. Maintain `socketIndex: Map<socketId, { roomCode, playerId }>`.
  - **Inputs / Outputs / Contracts:** `authenticateReconnect` returns `ROOM_NOT_FOUND` if room missing, `UNAUTHORIZED` if player missing or `verifyToken` fails.
  - **Edge Cases & Error Handling:** Room code lookup uppercases input first. `joinRoom` enforces `phase === 'LOBBY'` (`GAME_ALREADY_STARTED`), `playerOrder.length < config.maxPlayers` (`ROOM_FULL`), and unique `normalizedName` (`NAME_TAKEN`). `handleDisconnect` ignores stale socket IDs if already superseded by a newer tab.
  - **Verification Criteria:** Unit tests cover room creation, duplicate name reject, room-full (21st player) reject, valid reconnect superseding old socket, and janitor evicting rooms older than `ROOM_TTL_MS`.

- [ ] **T3.3 `AudioCueDispatcher`** *(Traces to: `[SRS-FR-035]`, `[SRS-FR-036]`, `[SRS-FR-037]`)*
  - **Target Files:** `packages/server/src/services/audioCueDispatcher.ts`
  - **Logic & Behavior:** Expose `createCue(room, cueId, playerName?): AudioCueDTO` incrementing `room.lastAudioSeq` and saving `room.lastAudioCue`. Map each `AudioCueId` to its exact public English `fallbackText` matching `ARCHITECTURE.md` §9.2. Expose `emitCueToHost(io, room, cue)` targeting strictly `host.activeSocketId` when connected.
  - **Inputs / Outputs / Contracts:** Never emits to non-Host sockets or `room:<code>`.
  - **Edge Cases & Error Handling:** If Host socket is temporarily null during reconnect, skip emit safely without throwing (and do not replay old cues upon reconnect to avoid overlapping audio).
  - **Verification Criteria:** Unit test confirms `seq` monotonically increases, `fallbackText` exists for all 13 `AudioCueId` values, and non-Host sockets receive zero `audio:cue` calls.

- [ ] **T3.4 Per-Socket `RateLimiter`** *(Traces to: `[SRS-NFR-007]`, `[SRS-ERR-017]`)*
  - **Target Files:** `packages/server/src/socket/rateLimiter.ts`
  - **Logic & Behavior:** Implement per-socket token bucket map with two buckets: `'killer_select'` (`capacity: 10, refillPerWindow: 10, windowMs: 2_000`) and `'default'` (`capacity: 5, refillPerWindow: 5, windowMs: 2_000`). Expose `consume(socketId, bucket): boolean` and `cleanup(socketId)`.
  - **Inputs / Outputs / Contracts:** Returns `false` when bucket exhausted (caller replies with `RATE_LIMITED`).
  - **Edge Cases & Error Handling:** Call `cleanup(socketId)` on every socket disconnect to prevent unbounded memory growth.
  - **Verification Criteria:** Added tests in `cryptoAndRateLimit.test.ts` verify 10 Killer taps allowed / 11th rejected, 5 default events allowed / 6th rejected, and tokens refill after `2000ms`.

- [ ] **T3.5 `SocketGateway` (All 18 C→S & 6 S→C Events + RBAC)** *(Traces to: `[SRS-FR-001]`–`044`, `[SRS-NFR-001]`, `[SRS-NFR-007]`, `[SRS-NFR-009]`)*
  - **Target Files:** `packages/server/src/socket/socketGateway.ts`
  - **Logic & Behavior:** Configure Socket.IO with `transports: ['websocket', 'polling']`, `pingInterval: 10000`, `pingTimeout: 20000`, `maxHttpBufferSize: 16_384`, optional `cors`. Wire **all 18 Client → Server events** (`room:create`, `room:join`, `room:reconnect`, `room:config_update`, `room:kick`, `room:start`, `room:play_again`, `role:ack`, `night:killer_select`, `night:doctor_confirm`, `night:police_confirm`, `day:vote_confirm`, `host:pause`, `host:resume`, `host:end_discussion`, `host:force_advance`, `host:restart_lobby`, `host:end_game`). Execute a centralized `applyEffects(room, effects)` helper that iterates over each player socket individually calling `StateProjector.projectRoomForPlayer()`, emits `killer:grid_update` strictly to `room:<code>:killers`, emits `police:result` strictly to that Police socket, emits `audio:cue` strictly to Host socket, updates Socket.IO room joins/leaves, and schedules `TimerScheduler`.
  - **Inputs / Outputs / Contracts:** Every handler validates input via Zod (`INVALID_PAYLOAD`), checks rate limit (`RATE_LIMITED`), resolves authenticated context (`UNAUTHORIZED`), delegates to `GameEngine`, and returns `AckResponse` with `serverTimeMs: Date.now()`.
  - **Edge Cases & Error Handling:** Wrap every handler in try/catch to log unexpected errors safely without leaking stack traces or secret game state to clients. On `room:reconnect`, emit `session:superseded` to displaced socket and disconnect it, then re-push `killer:grid_update` / `police:result` if applicable. On Host disconnect in active game, call `scheduleHostDisconnectPause(roomCode, config.hostDisconnectPauseMs)`.
  - **Verification Criteria:** Compile cleanly (`npm run build -w @mafia/server`) and verify zero unused/unhandled events vs. `@mafia/shared/src/events.ts`.

- [ ] **T3.6 Fastify Bootstrap, Security Headers, `/health`, SPA Fallback & Graceful Shutdown** *(Traces to: `[SRS-CON-001]`, `[SRS-NFR-008]`, `[spec conflict #6]`)*
  - **Target Files:** `packages/server/src/app.ts`, `packages/server/src/index.ts`
  - **Logic & Behavior:** Register `@fastify/helmet` with strict CSP (`defaultSrc 'self'`, `scriptSrc 'self'`, `styleSrc 'self' 'unsafe-inline'`, `imgSrc 'self' data:`, `mediaSrc 'self' blob:`, `connectSrc 'self' ws: wss:`), `referrerPolicy: 'no-referrer'`, `xContentTypeOptions: true`. Register `GET /health` returning `{ status: 'ok', uptimeSec, activeRooms }`. Serve `packages/client/dist` via `@fastify/static`. Add `setNotFoundHandler` serving `index.html` for non-`/socket.io`, non-`/health` GET requests (enabling `?room=CODE` deep links). Optionally load `TLS_CERT_PATH` + `TLS_KEY_PATH` into Fastify `https` config. On `SIGINT`/`SIGTERM`, clear timers, stop janitor, close Socket.IO & Fastify cleanly.
  - **Inputs / Outputs / Contracts:** Single-origin HTTP(S) + Socket.IO upgrade on `config.host:config.port`. Configure Pino redaction paths (see Section 6).
  - **Edge Cases & Error Handling:** If `client/dist` does not exist yet in dev API-only mode, log warning and still serve `/health` + Socket.IO.
  - **Verification Criteria:** Start server and verify `curl -s http://localhost:3000/health` returns `200 {"status":"ok",...}` and `curl -I http://localhost:3000/` includes `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.

---

### Phase 4: Mobile-First PWA Client, Audio Engine & All 12 Screens

- [ ] **T4.1 Vite + React 19 + Tailwind v4 + Workbox PWA & Placeholder Audio** *(Traces to: `[SRS-NFR-011]`, `[SRS-NFR-013]`, `[SRS-NFR-014]`)*
  - **Target Files:** `packages/client/vite.config.ts`, `packages/client/index.html`, `packages/client/src/index.css`, `packages/client/public/icons/*.png`, `scripts/generate-placeholder-audio.mjs`, `packages/client/public/audio/*.mp3`
  - **Logic & Behavior:** Configure Vite dev proxy (`/socket.io` with `ws: true`, `/health` → `http://localhost:3000`), `@tailwindcss/vite`, and `vite-plugin-pwa` with `registerType: 'autoUpdate'`, dark manifest (`theme_color: '#0d0d0f'`, `background_color: '#0d0d0f'`, `display: 'standalone'`), and Workbox `globPatterns: ['**/*.{js,css,html,svg,png,mp3,woff2}']`. Define dark editorial palette tokens in `index.css` (near-black charcoal `#0d0d0f`, surface `#17171c`, muted crimson `#b83232`, warm gold `#c9a24b`, muted emerald `#2f7d57`, off-white `#f2efe9`, grey `#9ca0ab`). Run `generate-placeholder-audio.mjs` to emit all 12 valid `.mp3` clips.
  - **Inputs / Outputs / Contracts:** Clean PWA manifest + precached audio assets ready for offline shell loading.
  - **Edge Cases & Error Handling:** Ensure `user-scalable=no` is avoided for accessibility; use `viewport-fit=cover` for notched phones and `dvh` heights to prevent mobile browser bar clipping.
  - **Verification Criteria:** `npm run build -w @mafia/client` produces `dist/sw.js`, `dist/manifest.webmanifest`, and all 12 `dist/audio/*.mp3` entries in the Workbox precache manifest.

- [ ] **T4.2 `SocketClient`, `ClockSync` & Zustand `useGameStore`** *(Traces to: `[SRS-CON-009]`, `[SRS-CON-010]`, `[SRS-NFR-004]`, `[SRS-NFR-010]`)*
  - **Target Files:** `packages/client/src/net/socketClient.ts`, `packages/client/src/net/clockSync.ts`, `packages/client/src/store/useGameStore.ts`
  - **Logic & Behavior:** Store **only** `{ roomCode, playerId, sessionToken }` in `localStorage` under key `mafia.session.v1`. Connect singleton Socket.IO client (`transports: ['websocket', 'polling']`, auto-reconnect). On `connect`, if session exists, automatically emit `room:reconnect`; on `ROOM_NOT_FOUND` clear `localStorage` and surface `'expired'`. Compute `clockOffsetMs` with midpoint RTT smoothing `(t0 + t1) / 2` on initial connect and update on every snapshot/ack. Provide `useCountdown(targetEpochMs)` ticking at `200ms`. Zustand store keeps `snapshot`, `killerGrid` (wiped whenever `snapshot.phase !== 'KILLER_PHASE'`), `policeResult` (wiped whenever `snapshot.phase !== 'POLICE_PHASE'`), `connectionState`, `superseded`, `audioPrefs` (volume, chimeToggle).
  - **Inputs / Outputs / Contracts:** Typed `emitAck(event, payload): Promise<AckResponse<T>>` helper wrapping callbacks with `10s` timeout.
  - **Edge Cases & Error Handling:** Trigger `room:reconnect` on `visibilitychange` when tab returns to foreground on iOS Safari. Clear `killerGrid`/`policeResult` immediately on phase transitions or logout.
  - **Verification Criteria:** Typecheck clean; inspect DevTools `localStorage` confirming zero `role`/`team` keys exist.

- [ ] **T4.3 `AudioController` & `WakeLockManager`** *(Traces to: `[SRS-FR-034]`–`038`, `[SRS-ERR-009]`, `[U-02]`)*
  - **Target Files:** `packages/client/src/audio/audioController.ts`, `packages/client/src/audio/wakeLock.ts`
  - **Logic & Behavior:** `AudioController` preloads all 12 `.mp3` clips from `/audio/`. Provides `unlockAudio()` (user gesture plays brief silent/chime buffer to unlock iOS/Android autoplay), `enqueueCue(cue: AudioCueDTO)` (FIFO queue, ignores any `cue.seq <= lastPlayedSeq`), volume setter, and `onAudioBlocked` callback on `NotAllowedError`. For `PLAYER_ELIMINATED_NIGHT`, play `chime_soft.mp3` then attempt `window.speechSynthesis.speak("Last night, <Name> was eliminated.")`, silently falling back to chime + on-screen headline if unavailable or errored (**U-02**). `WakeLockManager` wraps `navigator.wakeLock.request('screen')` with automatic `visibilitychange` re-acquire and graceful no-op when unsupported.
  - **Inputs / Outputs / Contracts:** Only activated when `snapshot.me.isHost === true`; non-Host devices never invoke `play()`.
  - **Edge Cases & Error Handling:** Guard `speechSynthesis` with a `4s` safety timeout so a hung iOS TTS utterance never stalls the FIFO queue.
  - **Verification Criteria:** Manual browser check confirms clicking **Test Speaker Audio** unlocks playback and duplicate `seq` cues are ignored.

- [ ] **T4.4 Shared UI Components & `HostControlsDrawer`** *(Traces to: `[SRS-FR-016]`, `[SRS-FR-039]`, `[SRS-NFR-013]`–`015`)*
  - **Target Files:** `packages/client/src/components/Button.tsx`, `CountdownTimer.tsx`, `ConnectionBadge.tsx`, `PlayerCard.tsx`, `WakeBufferGate.tsx`, `HostControlsDrawer.tsx`
  - **Logic & Behavior:** Build mobile-first dark UI primitives with minimum `48×48px` tap targets, visible focus rings, and text+icon badges (never color-only). `WakeBufferGate` displays a `5→0` countdown ring and large **Ready to Act** button; unlocks locally on tap OR auto-unlocks when `Date.now() + clockOffsetMs >= wakeBufferEndsAt`. `HostControlsDrawer` renders a compact gear icon (visible **only** when `snapshot.me.isHost`) opening a bottom sheet with Pause/Resume, End Discussion Early (`DISCUSSION`), Force Advance (`ROLE_REVEAL`, `DAY_ANNOUNCEMENT`, paused), Kick Player (`LOBBY`/paused with confirm step), Restart to Lobby (confirm), End Game (confirm), and audio volume/resume controls.
  - **Inputs / Outputs / Contracts:** Zero secret role props accepted by `HostControlsDrawer`.
  - **Edge Cases & Error Handling:** Disable double-taps while an ack is in flight. Display `"Tap to Resume Audio"` banner inside Host view whenever `audioBlocked === true`.
  - **Verification Criteria:** Zero horizontal overflow at `360px` width; `HostControlsDrawer` exposes zero secret state.

- [ ] **T4.5 Landing, Lobby & Secret Role Reveal Screens** *(Traces to: `[SRS-FR-001]`–`012`, `[SRS-FR-034]`, `[SRS-ERR-010]`–`011`)*
  - **Target Files:** `packages/client/src/screens/LandingScreen.tsx`, `LobbyScreen.tsx`, `RoleRevealScreen.tsx`
  - **Logic & Behavior:**
    - `LandingScreen`: **Create Room** / **Join Room** toggle, auto-prefill `?room=CODE` from URL query, inline name/code validation errors (`NAME_TAKEN`, `ROOM_NOT_FOUND`, `ROOM_FULL`).
    - `LobbyScreen`: Large room code banner + Copy Link button (`?room=CODE`), live player roster with connection dots (Host sees Kick buttons), suggested role preset pill + editable Killers/Doctors/Police steppers (Villagers auto-computed), Game Mode (`CLASSIC`/`ROLE_REVEAL`/`KILLER_REVEAL`), Tie Rule (`RUNOFF`/`FULL_REVOTE`), timer inputs, mandatory Host **Test Speaker Audio** button gating **Start Game**, inline `validateGameConfig` messages.
    - `RoleRevealScreen`: Private role card with team badge, concise ability description, `fellowKillerIds` names (Killers only), **"I've Seen My Role — Ready"** button (`role:ack`), calm waiting state showing ready count.
  - **Inputs / Outputs / Contracts:** Uses `emitAck` directly; disables config edits for non-Host players.
  - **Edge Cases & Error Handling:** Warn Host if `audioUnlocked === false` before allowing `room:start`. Non-Host players see `"Waiting for Host to start..."`.
  - **Verification Criteria:** Test two browser tabs joining via code, tweaking roles, testing audio, starting, and confirming roles privately.

- [ ] **T4.6 Night Screens (Sleeping, Killer Grid+Chips, Doctor, Police+Result)** *(Traces to: `[SRS-CON-008]`, `[SRS-FR-014]`–`022`, `[SRS-NFR-015]`)*
  - **Target Files:** `packages/client/src/screens/SleepingScreen.tsx`, `KillerNightScreen.tsx`, `DoctorNightScreen.tsx`, `PoliceNightScreen.tsx`
  - **Logic & Behavior:**
    - `SleepingScreen`: Ultra-dark neutral canvas (`#08080a`), dim `"City is sleeping..."` text, zero animations/role colors/sounds/haptics. Also shown to locked actors and dead players.
    - `KillerNightScreen`: Wrapped in `WakeBufferGate`. Displays shared `30→0` timer, living non-Killer `PlayerCard`s with live teammate name badges from `killerGrid.selections`, 4 optional 1-tap Signal Chips (`Police?`, `Doctor?`, `Dangerous`, `Trust me` → sends `POLICE_Q | DOCTOR_Q | DANGEROUS | TRUST_ME`), offline badge if a teammate disconnected (**U-01**). When `killerGrid.isLocked`, transitions cleanly to `"Target locked — close your eyes and wait for audio"` until `phaseEndsAt`.
    - `DoctorNightScreen`: Wrapped in `WakeBufferGate`. Lists all living players (including self tagged `"You"`). Two-step **Tap → Confirm Save** prevents accidental slips. Locks with calm waiting text until `phaseEndsAt`.
    - `PoliceNightScreen`: Wrapped in `WakeBufferGate`. Lists living non-self players. Two-step **Tap → Confirm Investigate**. On `police:result`, displays high-contrast card (`"Killer"` vs `"NOT a Killer"`) kept readable until `phaseEndsAt`.
  - **Inputs / Outputs / Contracts:** Killer taps emit immediately (allowing switches); Doctor/Police emit only on Confirm button tap.
  - **Edge Cases & Error Handling:** Zero haptics (`navigator.vibrate`) or audio cues anywhere on night screens. Ensure inactive players during `KILLER_PHASE`, `DOCTOR_PHASE`, and `POLICE_PHASE` all render the **exact identical** `SleepingScreen`.
  - **Verification Criteria:** Inspect live DOM across 4 tabs during night cycle confirming non-active roles cannot distinguish active phase or lock state.

- [ ] **T4.7 Day Announcement, Discussion, Voting+Skip, Game Over & `App.tsx` PhaseRouter** *(Traces to: `[SRS-FR-023]`–`033`, `[SRS-ERR-002]`–`003`, `[SRS-ERR-008]`, `[SRS-ERR-016]`)*
  - **Target Files:** `packages/client/src/screens/DayAnnouncementScreen.tsx`, `DiscussionScreen.tsx`, `VotingScreen.tsx`, `GameOverScreen.tsx`, `packages/client/src/App.tsx`, `packages/client/src/main.tsx`
  - **Logic & Behavior:**
    - `DayAnnouncementScreen`: Prominent casualty headline (or `"Nobody was eliminated last night."`), applies `revealedRole`/`revealedIsKiller` badges per `GameMode`.
    - `DiscussionScreen`: Shared `CountdownTimer`, living/eliminated roster, Host quick action button (`End Discussion` / `Pause`).
    - `VotingScreen`: Banner showing Round 1 / Round 2 (`RUNOFF` or `FULL_REVOTE`), eligible non-self `PlayerCard`s, prominent **Skip (Vote Nobody)** button (always enabled per **U-04**), two-step Confirm Vote, waiting state with `submittedCount / totalLivingCount`. Dead players see spectator view.
    - `GameOverScreen`: Winning team banner (`CITY`, `MAFIA`, or `HOST_ENDED`), duration & night count, full role reveal table, night-by-night outcome/save/investigation timeline (no Killer taps/chips), aggregate vote history, Host **Play Again** button.
    - `App.tsx`: Top-level `PhaseRouter` rendering exact screen by `snapshot.phase`, `me.isAlive`, `me.role`. Renders overlays for `isPaused` (explicit message when `pausedByHostDisconnect`), `superseded` (`"Opened in another tab"`), `expired` (`"Session expired — Back to Home"`), `audioBlocked` banner on Host, `HostControlsDrawer`, and `ConnectionBadge`.
  - **Inputs / Outputs / Contracts:** Registers Workbox SW in `main.tsx`. Mounts `WakeLockManager` + `AudioController` strictly when `me.isHost`.
  - **Edge Cases & Error Handling:** Ensure night phase screens render `SleepingScreen` for dead players and non-active roles even after refresh.
  - **Verification Criteria:** `npm run build` succeeds across all 3 workspaces (`shared`, `server`, `client`) with zero TypeScript errors.

---

### Phase 5: Verification Suites, Hardening & Deployment

- [ ] **T5.1 Deterministic Test Fixtures & Complete Unit / Privacy-Leak Suite** *(Traces to: `[SRS-NFR-005]`, `[SRS-NFR-016]`, `[srs.md §9]`)*
  - **Target Files:** `tests/fixtures/roomFixtures.ts`, `tests/unit/validation.test.ts`, `roleAssigner.test.ts`, `nightResolver.test.ts`, `voteResolver.test.ts`, `winChecker.test.ts`, `stateProjector.test.ts`, `cryptoAndRateLimit.test.ts`, `gameEngine.test.ts`
  - **Logic & Behavior:** Implement exhaustive unit coverage across every pure module, explicitly asserting zero forbidden keys (`sessionTokenHash`, `activeSocketId`, `normalizedName`, `killerSelections`, `signal`, `doctorSaves`, `policeChecks`, `votes`, `privateNightHistory`) in every unauthorized projection.
  - **Inputs / Outputs / Contracts:** 100% deterministic under Vitest (`vi.useFakeTimers()`).
  - **Edge Cases & Error Handling:** Cover all 18 `SRS-ERR-*` scenarios reachable at engine/projector level.
  - **Verification Criteria:** `npm test -- tests/unit` passes 100% with exit code `0`.

- [ ] **T5.2 Full-Game & Fake-Timer Reconnect Integration Suite** *(Traces to: `[SRS-FR-014]`, `[SRS-FR-015]`, `[SRS-FR-041]`–`044`, `[SRS-NFR-010]`, `[SRS-NFR-012]`)*
  - **Target Files:** `tests/integration/fullGame.test.ts`, `tests/integration/reconnectAndTiming.test.ts`
  - **Logic & Behavior:** Spin up real Fastify + Socket.IO server on ephemeral port `0` with real `socket.io-client` instances:
    1. `fullGame.test.ts`: 8-player match (`2K, 1D, 1P, 4V`) through Night 1 (Killer grid + chip + unanimity, Doctor self-save, Police check), Day 1 (vote tie → Runoff with `SKIP`), Night 2, Win condition, verify `GameOverSummary` has **zero** tap/chip history, invoke `room:play_again`, and verify clean reset across 2 consecutive matches.
    2. `reconnectAndTiming.test.ts`: Kill Doctor and Police, verify subsequent `DOCTOR_PHASE` and `POLICE_PHASE` still emit wake/sleep cues and run the exact full fixed duration; test player mid-vote refresh recovering snapshot; test duplicate tab triggering `session:superseded`; test Host offline `>10s` triggering `pausedByHostDisconnect: true` auto-pause and Host resume; test rate-limit burst returning `RATE_LIMITED`.
  - **Inputs / Outputs / Contracts:** Always tear down sockets, timers, janitor, and HTTP server in `afterEach`.
  - **Edge Cases & Error Handling:** Assert zero open handles and zero unhandled promise rejections.
  - **Verification Criteria:** `npm test` (unit + integration) exits `0` cleanly.

- [ ] **T5.3 Multi-Stage `Dockerfile`, LAN Smoke Test & Real-Device QA Checklist** *(Traces to: `[SRS-CON-001]`, `[SRS-NFR-003]`, `[SRS-NFR-011]`, `[SRS-NFR-013]`)*
  - **Target Files:** `Dockerfile`, `.dockerignore`
  - **Logic & Behavior:** Author two-stage `node:22-alpine` Dockerfile: Stage 1 (`builder`) installs workspaces and runs `npm run build`; Stage 2 (`runner`) copies only `packages/shared/dist`, `packages/server/dist`, `packages/client/dist`, production `node_modules`, runs as non-root `node` user, exposes `3000`, defines `HEALTHCHECK` against `http://127.0.0.1:3000/health`, and executes `node packages/server/dist/index.js`.
  - **Inputs / Outputs / Contracts:** Single self-contained production image.
  - **Edge Cases & Error Handling:** Verify graceful `SIGTERM` shutdown, optional `HOST=0.0.0.0` LAN mode reachability from mobile device, and real iOS Safari + Android Chrome Bluetooth speaker unlock test.
  - **Verification Criteria:** `docker build -t mafia-app .` succeeds; running container responds `200` on `/health` and serves PWA with working WebSocket upgrade.

---

## 6. Cross-Cutting Concerns (NFRs)

| Concern | Concrete Implementation Rule | SRS Trace |
|---|---|---|
| **Authentication & RBAC** | Every room-bound event (except `room:create`, `room:join`, `room:reconnect`) reads `{ roomCode, playerId }` strictly from server-side `socketIndex` bound at handshake/join/reconnect—never trusting client-supplied `senderId` or `isHost`. Verify 192-bit `sessionToken` via `SHA-256` + `crypto.timingSafeEqual`. Prune `room:<code>:killers` immediately on death/kick/reset. | `SRS-FR-041`–`043`, `SRS-NFR-006` |
| **Structured Logging & Redaction** | Use Fastify's built-in Pino logger with `LOG_LEVEL`. Log room lifecycle metadata (`roomCode`, `phase`, `phaseVersion`, `playerCount`, `durationMs`, error `code`). **MUST NEVER** log `sessionToken`, `sessionTokenHash`, `role`, `team`, `killerSelections`, `signal`, `doctorSaves`, `policeChecks`, `policeResults`, or `votes` at any level below `debug`—and never in production. Configure Pino `redact` for `['*.sessionToken', '*.sessionTokenHash', '*.role', '*.killerSelections', '*.doctorSaves', '*.policeChecks', '*.votes']`. | `SRS-NFR-005` |
| **Rate Limiting & Input Hardening** | Token bucket per `socket.id`: `10 / 2s` for `night:killer_select`, `5 / 2s` for all other mutating events; clean up on disconnect. Zod validates every payload before `GameEngine`. `maxHttpBufferSize: 16_384`. Security headers via `@fastify/helmet` (strict CSP, `no-referrer`, `nosniff`). React renders user text exclusively via JSX escaping (zero `dangerouslySetInnerHTML`). | `SRS-CON-011`, `SRS-NFR-007`–`008` |
| **Caching & State Hygiene** | Workbox Service Worker precaches app shell + 12 `.mp3` clips (~600 KB–1 MB) with `autoUpdate`. Disable HTTP caching on `/health` and `index.html`; immutable long-cache on hashed `/assets/*`. Server stores rooms purely in RAM with `2h` idle TTL janitor (`5 min` sweep). Client `localStorage` holds only `{ roomCode, playerId, sessionToken }` + audio volume/chime preference. | `SRS-CON-002`, `SRS-CON-009`, `SRS-NFR-011` |
| **Data Privacy & Anti-Timing-Leaks** | Fixed `5s + 30s` night phases always run to `phaseEndsAt` regardless of early lock or dead roles. Wipe `night.killerSelections` and chips immediately at end of `KILLER_PHASE`. Inactive/dead/locked players render identical low-glare `SleepingScreen` with zero haptics/sounds/animations. Host receives zero extra secret fields. | `SRS-CON-007`–`008`, `SRS-FR-019`, `SRS-NFR-015` |
| **Transport & Clock Sync** | Socket.IO `pingInterval: 10000`, `pingTimeout: 20000`, `transports: ['websocket', 'polling']`. Clients render timers locally from `phaseEndsAt - (Date.now() + clockOffsetMs)` (`200ms` tick); zero per-second server broadcast ticks. | `SRS-NFR-002`, `SRS-NFR-004`, `SRS-NFR-009` |

---

## 7. End-to-End Testing & Definition of Done

### 7.1 Acceptance Criteria → Concrete Test Mapping

| SRS Requirement / Decision | Test Layer | Concrete Test Case |
|---|---|---|
| `SRS-FR-001`–`008`, `U-05` | Unit + Integration | Create room (5-char unambiguous code), join 20 players OK, 21st returns `ROOM_FULL`, duplicate name (different case) returns `NAME_TAKEN`, invalid start configs (`3` players, `0` Killers, `K >= N-K`, `K+D+P > N`) return `INVALID_CONFIG`. |
| `SRS-FR-009`–`012` | Unit (`stateProjector`) | Assert CSPRNG role counts exact; assert Host-as-Villager, Doctor, Police, Dead snapshots contain zero forbidden role/action keys; assert Killer snapshot contains only `fellowKillerIds`. |
| `SRS-FR-013`–`016`, `SRS-CON-007` | Integration (fake timers) | Eliminate all Doctors & Police; run next night and verify `DOCTOR_PHASE` and `POLICE_PHASE` still emit wake/sleep cues and last exact `wakeBufferSec + nightActionSec`. |
| `SRS-FR-017`–`019`, `U-01` | Unit + Integration | Killer taps/chips broadcast only to `:killers`; unanimous match locks early & waits to `phaseEndsAt`; offline Killer keeps denominator; `2v1` resolves to max tap; `1v1` tie and `0` taps kill nobody; `killerSelections` wiped on phase exit. |
| `SRS-FR-020`–`022` | Unit + Integration | 2 Doctors save 2 distinct targets (both protected); self-save succeeds; same target saved Nights 1 & 2 succeeds; killed Police still receives accurate private `police:result` before dawn death. |
| `SRS-FR-023`–`029`, `U-04` | Unit + Integration | Verify `CLASSIC`, `ROLE_REVEAL`, `KILLER_REVEAL` dawn outputs; self/dead vote rejected; `SKIP` strictly highest or tied = no kill; Round 1 tie triggers `RUNOFF` (with `SKIP` allowed) or `FULL_REVOTE`; Round 2 tie = no kill; dead Killer removed from `:killers`. |
| `SRS-FR-030`–`033` | Integration | City win (`0` Killers) and Mafia win (`Killers >= Non-Killers`) trigger immediately after both dawn and day votes; `GameOverSummary` has zero Killer taps/chips; `room:play_again` resets cleanly for match #2. |
| `SRS-FR-034`–`038`, `U-02` | Live Mobile QA | iOS Safari + Android Chrome connected to Bluetooth speaker: Test Audio unlocks playback, fixed `.mp3` clips play sequentially without overlap, eliminated player name speaks via TTS (and falls back cleanly when muted/unavailable), Wake Lock keeps Host screen awake. |
| `SRS-FR-039`–`045`, `U-03` | Integration (fake timers) | Player refresh recovers exact state & timer; second tab emits `session:superseded`; Host refresh keeps `isHost` without replaying old cues; Host offline `>10s` sets `isPaused = true, pausedByHostDisconnect = true`; idle room evicted after `ROOM_TTL_MS`. |
| `SRS-NFR-001`–`015` | Automated + Manual QA | `state:snapshot` JSON `<= 2 KB`; rate limiter rejects bursts; `360px` viewport zero horizontal scroll; `>= 48px` tap targets; WCAG AA contrast verified; neutral low-glare sleeping screen confirmed in dark room. |

### 7.2 MVP v1.0 Definition of Done

- [ ] All **25 tasks** (`T1.1`–`T5.3`) completed with zero `TODO` / placeholder stubs.
- [ ] `npm run typecheck`, `npm run build`, and `npm test` all exit `0` cleanly.
- [ ] Zero secret-leak failures in `tests/unit/stateProjector.test.ts` (including Playing Host isolation and zero Killer taps/chips in `GameOverSummary`).
- [ ] Zero external DB/Redis/auth dependencies introduced (`package.json` matches Section 3.2).
- [ ] All 7 spec conflicts in Section 1 resolved consistently across `shared`, `server`, and `client`.
- [ ] `docker build -t mafia-app .` succeeds and `/health` reports `200 OK`.
- [ ] Live playtest completed with **6–10 real phones** over mixed mobile data + Wi-Fi paired to a Bluetooth speaker through at least **2 consecutive matches** (including 1 browser refresh and 1 tie vote).
- [ ] Placeholder `.mp3` files replaced with final spoken announcement recordings prior to public group launch.
