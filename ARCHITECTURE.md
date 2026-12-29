# System Architecture Document
**MAFIA · Version 1.0 · Technical Architecture & Implementation Blueprint**

| Field | Value |
|---|---|
| **Document Version** | 1.0 |
| **Source Specification** | [PRD.md](file:///Users/namankejriwal/Downloads/mafia/PRD.md) (Version 1.0, Approved 2026-12-28) |
| **Status** | Approved — Ready for Milestone 1 Implementation |
| **Last Updated** | 2026-12-28 |
| **Target Runtime** | Mobile-first PWA + Single-Node Authoritative Node.js/Socket.IO Server |

---

## 01. Overview, Requirement Status & PRD Reconciliation

This document defines the complete, implementation-ready system architecture for **MAFIA**, an in-person social deduction game that automates the traditional Godfather role. An engineer or AI coding agent should be able to scaffold and implement Milestone 1 through Milestone 4 directly from this specification without making major architectural guesses.

### 1.1 Decision Status Tags

Every significant requirement or design decision in this document carries one of three explicit markers:

| Tag | Meaning |
|---|---|
| `[CONFIRMED]` | Locked product requirement explicitly decided in `PRD.md` v1.0. Do not alter without Product Owner approval. |
| `[RECOMMENDED]` | Proposed engineering architecture chosen for simplicity, security, reliability, and low operational overhead. |
| `[UNRESOLVED]` | Ambiguity, edge case, or policy trade-off requiring explicit Product Owner confirmation before or during implementation. |

### 1.2 Reconciliation: Prompt Assumptions vs. Finalized `PRD.md` v1.0

Several phrases in older drafts (Draft v2.0) and the architecture brief conflict with decisions already finalized in `PRD.md` v1.0. The table below resolves every discrepancy explicitly before the design begins:

| Area | Earlier Assumption / Draft v2.0 | Authoritative `PRD.md` v1.0 Reality | Architectural Resolution |
|---|---|---|---|
| **Networking** | Local Wi-Fi server running on Host device | `[CONFIRMED]` Hosted HTTPS/WSS server enabling players to join over **mobile data or Wi-Fi** (no phone-hosted server). | Deploy one lightweight self-contained Node.js process serving both static PWA assets and Socket.IO WSS. **Also** support zero-internet LAN mode by running the exact same process on a laptop hotspot (`HOST=0.0.0.0 PORT=3000 npm start`). |
| **Killer Communication** | Free-text private Killer chat + proposal lock | `[CONFIRMED]` **Live Tap-Consensus Grid + 1-Tap Signal Chips** (`Police?`, `Doctor?`, `Dangerous`, `Trust me`). Zero free-text chat exists. | Implement ephemeral per-night `killerSelections` map broadcast only to `room:<code>:killers`. Wipe immediately when `KILLER_PHASE` ends; never store in history. |
| **Database** | Persistent SQLite (8 tables) + admin audit logs | `[CONFIRMED]` **In-memory** active room state with TTL cleanup; no SQLite or audit log DB required. | Use `InMemoryRoomStore` (`Map<RoomCode, RoomState>`) behind an `IRoomStore` interface so future Redis/DB scaling requires zero game-engine changes. |
| **Host Role** | Dedicated non-playing Host operator dashboard | `[CONFIRMED]` **Playing Host** — room creator receives a normal secret role, pairs phone to Bluetooth speaker, and gets a compact `Host Controls` drawer. | Apply the exact same zero-trust allowlist projection to the Host socket as any other player; add `audio:cue` (public only) and authorized `host:*` commands. |
| **Night Timing** | Variable role timers, early phase skip on submit | `[CONFIRMED]` Fixed shared server clock (`5s` Wake Buffer + `30s` Action window); **dead roles are never skipped**. | `TimerScheduler` advances strictly by server UTC epoch timestamps (`phaseEndsAt`) regardless of early lock or role deaths. |
| **Local Offline Play** | Static browser-only offline multiplayer | `[CONFIRMED]` In-person games still require one authoritative server (impossible in pure static browser tabs). | PWA Service Worker precaches app shell + `.mp3` voice clips for instant, low-bandwidth resilience; WebSocket handles tiny `< 1 KB` state frames. |

---

## 02. High-Level System Architecture

`[RECOMMENDED]` Use a **single self-contained authoritative Node.js server** behind HTTPS/WSS (Fastify + Socket.IO) serving the compiled React PWA directly. Running HTTP static serving and WebSockets on the same origin eliminates CORS misconfiguration, simplifies TLS certificates, cuts hosting to one tiny container, and guarantees identical behavior in hosted cloud mode and optional local laptop LAN mode.

```mermaid
flowchart TD
    subgraph Room["Physical Game Room (Same Location)"]
        Host["Playing Host Phone (PWA + Service Worker)"]
        Speaker["Bluetooth / External Speaker"]
        P1["Player Phone 1 (PWA + Service Worker)"]
        P2["Player Phone 2 (PWA + Service Worker)"]
        PN["Player Phone N (PWA + Service Worker)"]
        Host -->|"Bluetooth / Wired Audio"| Speaker
    end

    subgraph Net["Network Layer (Mixed 4G/5G or Wi-Fi)"]
        HTTPS["HTTPS / WSS (Single Origin)"]
    end

    Host --> HTTPS
    P1 --> HTTPS
    P2 --> HTTPS
    PN --> HTTPS

    subgraph Server["Single Authoritative Node.js Server (Fastify + Socket.IO)"]
        Static["Static PWA Asset Server (dist/)"]
        GW["SocketGateway (Auth + Zod + Rate Limiter)"]
        SM["SessionManager (Tokens, Codes, TTL)"]
        GE["GameEngine (Pure State Machine + Resolvers)"]
        TS["TimerScheduler (Shared UTC Clock + phaseVersion)"]
        SP["StateProjector (Zero-Trust Allowlist DTOs)"]
        AD["AudioCueDispatcher (Public Cues Only)"]
        Store[("InMemoryRoomStore (IRoomStore Interface)")]
    end

    HTTPS --> Static
    HTTPS --> GW
    GW --> SM
    GW --> GE
    TS --> GE
    GE --> Store
    SM --> Store
    GE --> SP
    GE --> AD
    SP -->|"state:snapshot (per socket)"| GW
    SP -->|"killer:grid_update (killers room only)"| GW
    SP -->|"police:result (single police socket)"| GW
    AD -->|"audio:cue (host socket only)"| GW
```

### Core Architectural Invariants

1. **Single Source of Truth:** Only `GameEngine` mutates `RoomState`. Clients never compute game rules, win conditions, next phases, or vote tallies.
2. **Allowlist Zero-Trust Projection:** Clients never receive raw `RoomState`. Every outbound payload is constructed from scratch by `StateProjector.projectRoomForPlayer(room, playerId)` using an explicit allowlist.
3. **Single Shared Server Clock:** Every phase uses server-assigned UTC timestamps (`phaseStartedAt`, `wakeBufferEndsAt`, `phaseEndsAt`). Clients render countdowns purely from `phaseEndsAt - (Date.now() + clockOffsetMs)`.
4. **Monotonic Stale-Timer Protection:** Every phase transition increments `room.phaseVersion`. Scheduled `setTimeout` callbacks capture `expectedVersion` and no-op if the room has moved on, paused, or restarted.
5. **Night deadlines** use the configured wake buffer plus action window in every room. All living Killer or Doctor confirmations cap the remaining phase at five seconds. A null `wakeBufferEndsAt` during that wind-down survives pause and resume. Police and empty roles retain their normal deadline.
6. **Host Isolation:** The Playing Host receives no hidden game state beyond their own assigned secret role.

---

## 03. Technology Stack Recommendations & Justification

| Layer | Choice | Status | Justification | Rejected Alternatives |
|---|---|---|---|---|
| **Repo Layout** | npm workspaces monorepo (`shared`, `server`, `client`) | `[RECOMMENDED]` | Single TypeScript contract (`shared`) guarantees client & server never drift on event names, enums, or Zod schemas. | Separate repos (drift risk), Next.js full-stack (unnecessary SSR overhead; poor fit for stateful Socket.IO singletons). |
| **Frontend UI** | React 19 + TypeScript (`strict: true`) + Vite + Tailwind CSS v4 | `[RECOMMENDED]` | Fast HMR, tiny PWA bundle, first-class mobile responsiveness, zero runtime CSS overhead. | Next.js / Remix (SSR adds zero value to a real-time room app); vanilla JS (harder to maintain complex phase views). |
| **Client State** | Zustand | `[RECOMMENDED]` | Lightweight (~1 KB), trivial to replace snapshot atomically on `state:snapshot`, no boilerplate. | Redux Toolkit (excessive ceremony for a single projected room snapshot). |
| **PWA / Offline** | `vite-plugin-pwa` (Workbox) | `[RECOMMENDED]` | Precaches app shell + all static `.mp3` voice clips so poor indoor mobile data transmits only tiny JSON frames. | Custom raw Service Worker (error-prone cache invalidation). |
| **Backend Runtime** | Node.js 22 LTS + Fastify + `@fastify/static` | `[RECOMMENDED]` | High throughput, native TypeScript tooling support, clean single-origin static + Socket.IO upgrade handling. | Express (heavier legacy middleware), serverless functions / Vercel / Cloudflare Workers without Durable Objects (cannot hold persistent in-memory rooms cleanly). |
| **Real-Time** | Socket.IO v4 (`transports: ['websocket', 'polling']`) | `[RECOMMENDED]` | Built-in room scoping (`room:<code>:killers`), auto-reconnect with backoff, acknowledgements, heartbeat/ping, HTTP long-polling fallback on restrictive corporate/cafe Wi-Fi. | Raw `ws` (must rebuild rooms, acks, heartbeats, reconnect backoff, fallback); WebRTC P2P (NAT/TURN failures on mobile data; leaks authority to peers). |
| **Validation** | Zod | `[RECOMMENDED]` | Runtime schema validation on every incoming WebSocket event and room config payload; infers TS types directly. | Manual `if/typeof` checks (easy to miss edge cases or prototype pollution). |
| **State Storage** | In-memory `Map<RoomCode, RoomState>` behind `IRoomStore` | `[CONFIRMED]` + `[RECOMMENDED]` | Matches `PRD.md` v1.0. Zero DB ops, sub-microsecond access, ~10–20 KB per active room. `IRoomStore` keeps future Redis/DB swap clean. | SQLite (explicitly out of scope for MVP; adds native binary deploy issues & zero benefit for ephemeral 20-min games); Firebase/Supabase (adds external cloud vendor lock-in & auth complexity). |
| **Audio Engine** | Pre-recorded `.mp3`/`.webm` clips + Web Speech API hybrid | `[CONFIRMED]` + `[RECOMMENDED]` | Consistent, natural voice across iOS Safari & Android Chrome; works offline once precached; TTS only handles dynamic player names or fallback. | Speech-only TTS (inconsistent voices, stalls on iOS, breaks when Bluetooth resets). |
| **Testing** | Vitest (unit + fast state-machine sims + Socket.IO integration) | `[RECOMMENDED]` | Native Vite/TS speed; deterministic fake timers (`vi.useFakeTimers()`) for verifying `5s + 30s` night clocks and race conditions. | Manual phone-only testing (misses subtle timing & privacy leaks). |
| **Deployment** | Single Docker container on Fly.io / Railway / Render (region nearest players) | `[RECOMMENDED]` | Cheap (`$0–$5/mo`), automatic HTTPS/WSS certificates, zero cold-start issues during play sessions if kept warm. | Multi-region microservices (massive overkill for 1 room = ~10 players). |

---

## 04. Component-Level Architecture & Responsibilities

### 4.1 Backend Modules (`packages/server`)

| Component | Key Responsibilities | Boundaries / Contracts |
|---|---|---|
| **`SocketGateway`** | Attaches Socket.IO to Fastify HTTP server (alongside `GET /health` returning `200 { status: 'ok', uptimeSec, activeRooms }` and Fastify SPA `index.html` fallback for `?room=CODE` deep links). Authenticates handshakes/reconnects, enforces per-socket token-bucket rate limiting, validates every inbound payload via Zod, routes commands to `SessionManager`/`GameEngine`, invokes ack callbacks, and pushes projected outputs. | Never mutates `RoomState` directly. Drops any malformed or unauthenticated event cleanly with `{ ok: false, code, message }`. |
| **`SessionManager`** | Generates unambiguous room codes (`23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, 4–6 chars, default 5 chars = `33.5M` combinations), mints 192-bit opaque `sessionToken`s (`crypto.randomBytes(24).toString('base64url')`), maps `socketId ↔ { roomCode, playerId }`, handles duplicate-tab superseding, tracks connection timestamps, and runs TTL cleanup janitor every 5 min (default 2h idle TTL). | Holds no game-rule logic. Ensures case-insensitive name uniqueness (`normalizedName`). |
| **`GameEngine`** | Pure, deterministic state machine containing all Mafia rules: start validation, `crypto.randomInt` Fisher-Yates role shuffle, `role:ack` progression, Killer selection & early unanimous lock & `0:00` max-tap resolver, independent multi-Doctor save collection, independent multi-Police investigation evaluation, simultaneous dawn resolver, voting/Skip/Runoff/Full-Revote resolver, win-condition evaluator, and `Play Again` reset. | Takes `(room, command, nowMs)` and returns structured side effects (`eventsToEmit`, `nextTimerSpec`, `audioCues`). Pure functions simplify exhaustive unit testing. |
| **`TimerScheduler`** | Manages active `setTimeout` handles indexed by `roomCode`. Computes UTC timestamps (`phaseStartedAt`, `wakeBufferEndsAt`, `phaseEndsAt`), handles `pause` (stores `pausedRemainingMs` and clears handle) and `resume` (shifts timestamps forward by paused delta), and validates `phaseVersion` on every callback. | Never lets two timers run simultaneously for the same room. Cancels cleanly on room delete/restart. |
| **`StateProjector`** | Pure allowlist serializer converting internal `RoomState` into viewer-specific DTOs: `projectRoomForPlayer(room, playerId)`, `projectKillerGrid(room)`, `projectPoliceResult(room, playerId)`, and `projectGameOverSummary(room)`. | **Security choke point.** Zero references to private fields may escape unless viewer passes explicit role/phase checks. |
| **`AudioCueDispatcher`** | Emits strictly public `audio:cue` objects (`{ seq, cueId, text, playerName?, phaseVersion, timestamp }`) exclusively to the current Host's active socket. Records the last cue ID in `room.lastAudioCue` so Host can detect missed announcements without replaying stale history. | Never receives secret roles, Killer selections, Doctor saves, or Police targets. |
| **`IRoomStore` / `InMemoryRoomStore`** | Abstract async/sync repository (`create`, `get`, `save`, `delete`, `listExpired`). Default implementation uses a JavaScript `Map<string, RoomState>`. | Decouples engine from storage so Redis can be plugged in later if multi-instance scaling is ever required. |

### 4.2 Frontend Modules (`packages/client`)

| Component | Key Responsibilities |
|---|---|
| **`SocketClient & ClockSync`** | Singleton Socket.IO client wrapper. Automatically attaches `{ roomCode, playerId, sessionToken }` from `localStorage` on reconnect, handles exponential backoff, computes `clockOffsetMs = serverTimeMs - Date.now()` from every snapshot/ack, and routes `session:superseded` cleanly. |
| **`GameStore` (Zustand)** | Stores the latest `ClientGameSnapshot`, optional ephemeral `killerGrid` (wiped immediately when leaving `KILLER_PHASE`), optional ephemeral `policeResult` (wiped immediately when leaving `POLICE_PHASE`), connection status, and local UI preferences (volume, night ambience toggle). **Never** persists secret role or action state to `localStorage`. |
| **`AudioController`** | Manages preloaded `HTMLAudioElement`/Web Audio buffer pool for fixed `.mp3` announcements, sequential playback queue with `seq` deduplication, Web Speech API fallback for dynamic player names (with chime fallback if unavailable), volume control, and `audioUnlocked` state machine for iOS/Android autoplay recovery. |
| **`WakeLockManager`** | Requests `navigator.wakeLock.request('screen')` on the Host device (and optionally players during active phases), automatically re-acquiring on `visibilitychange`. Gracefully no-ops on unsupported browsers. |
| **`PhaseRouter & Views`** | Renders the single active screen strictly from `snapshot.phase`, `snapshot.me.isAlive`, and `snapshot.me.role`. Enforces dark neutral `SleepingScreen` during night phases for inactive/dead/locked players. |
| **`HostControlsDrawer`** | Minimal gear-button bottom sheet visible only when `snapshot.me.isHost === true`. Provides Pause/Resume, End Discussion Early, Force Advance (when paused/stuck), Kick Player, Restart to Lobby, and End Game. Contains **zero** secret role data. |

---

## 05. WebSocket Event Protocol & Critical Data Flows

### 5.1 Transport Envelope & Acknowledgements

Every Client → Server event uses Socket.IO acknowledgement callbacks returning a uniform discriminated union:

```ts
type AckResponse<T = undefined> =
  | { ok: true; serverTimeMs: number; data?: T }
  | { ok: false; code: ErrorCode; message: string; serverTimeMs: number };

type ErrorCode =
  | 'INVALID_PAYLOAD'
  | 'UNAUTHORIZED'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'NAME_TAKEN'
  | 'GAME_ALREADY_STARTED'
  | 'PLAYERS_NOT_READY'
  | 'INVALID_CONFIG'
  | 'WRONG_PHASE'
  | 'PLAYER_DEAD'
  | 'FORBIDDEN_ROLE'
  | 'FORBIDDEN_HOST_ONLY'
  | 'INVALID_TARGET'
  | 'ALREADY_SUBMITTED'
  | 'TIME_EXPIRED'
  | 'RATE_LIMITED';
```

### 5.2 Client → Server Events

| Event | Auth / Role | Valid Phase(s) | Payload (Zod-validated) | Behavior & Idempotency |
|---|---|---|---|---|
| `room:create` | Public | None | `{ displayName: string }` | Creates room with unique code, sets caller as Playing Host, returns `{ roomCode, playerId, sessionToken }`. |
| `room:join` | Public | `LOBBY` | `{ roomCode: string, displayName: string }` | Validates uniqueness & room cap; joins room as non-host player; returns `{ roomCode, playerId, sessionToken }`. |
| `room:reconnect` | Session token | Any | `{ roomCode, playerId, sessionToken }` | Validates token via `crypto.timingSafeEqual`; if already bound & connected on the same socket, unicasts fresh `state:snapshot` (+ permitted private replay) only to that socket; otherwise supersedes any stale socket, re-joins private rooms, and broadcasts presence to peers. |
| `room:config_update` | Host | `LOBBY` | `Partial<GameConfig>` | Updates role counts, game mode, tie-break rule, timers; broadcasts updated lobby snapshot. |
| `room:kick` | Host | `LOBBY` or paused | `{ targetPlayerId: string }` | Removes player (cannot kick self). If in active game, marks player eliminated/removed and checks win condition `[RECOMMENDED]`. |
| `room:ready` | Player | `LOBBY` | `{ ready: boolean }` | Sets the authenticated guest's flag and coalesces public lobby progress (`state:progress`); ignores host and no-op requests. |
| `room:start` | Host | `LOBBY` | `{}` | Validates config (`players >= 4`, `killers >= 1`, `killers < nonKillers`, sum ≤ total). Requires all players connected and all guests ready. Start confirms host readiness. Assigns roles, transitions to `ROLE_REVEAL`. |
| `room:play_again` | Host | `GAME_OVER` | `{}` | Resets roles, night state, votes, and history while keeping connected players and `GameConfig`; returns to `LOBBY`. |
| `role:ack` | Living player | `ROLE_REVEAL` | `{}` | Marks player ready (idempotent). When all players ready, starts `NIGHT_START`. |
| `night:killer_select` | Living Killer | `KILLER_PHASE` (active window) | `{ targetId: string, signal?: KillerSignal }` | Updates this Killer's live pick & optional chip (`POLICE_Q`, `DOCTOR_Q`, `DANGEROUS`, `TRUST_ME`; mapped to display labels in UI). Allowed to change freely until unanimous early lock or `phaseEndsAt`. Broadcasts `killer:grid_update` to `room:<code>:killers` only. |
| `night:doctor_confirm` | Living Doctor | `DOCTOR_PHASE` (active window) | `{ targetId: string }` | Locks protection for any living player (self & consecutive repeats allowed). Idempotent/rejects second submit (`ALREADY_SUBMITTED`). |
| `night:police_confirm` | Living Police | `POLICE_PHASE` (active window) | `{ targetId: string }` | Locks investigation for any living non-self player. Immediately emits private `police:result` to **only** that Police socket. |
| `day:vote_confirm` | Living player | `VOTING`, `VOTE_TIE_ROUND` | `{ targetId: string \| 'SKIP' }` | Locks secret vote. Rejects self-vote, dead target, or ineligible target during `RUNOFF`. Triggers `VOTE_RESOLUTION` early when all living players have voted. |
| `host:pause` | Host | Any active phase | `{}` | Freezes active timer (`pausedRemainingMs`), broadcasts snapshot, emits optional pause indicator. |
| `host:resume` | Host | Paused | `{}` | Resumes timer with new `phaseEndsAt = now + pausedRemainingMs`. |
| `host:end_discussion` | Host | `DISCUSSION` | `{}` | Ends discussion early and starts `VOTING`. |
| `host:force_advance` | Host | `ROLE_REVEAL` or `DAY_ANNOUNCEMENT` or paused | `{}` | Unblocks stalled ready check / announcement / stuck game without revealing any secrets. |
| `host:restart_lobby` | Host | Active game | `{}` | Aborts current match and returns room cleanly to `LOBBY`. |
| `host:end_game` | Host | Active game | `{}` | Terminates match early and emits `GAME_OVER` with winner `'HOST_ENDED'`. |

*Note on `5s` Wake Buffer & Night Secrecy (`PERF-001`):* Tapping **"Ready to Act"** during the `5s` wake buffer is strictly a **local client UI unlock**. Sleeping/non-acting players always receive the nominal `wakeBufferEndsAt` and `phaseEndsAt`. Early completion (`5s` Killer/Doctor, `8s` Police post-confirm read window) and dead-role randomized decoy timers (jittered around each role's per-room rolling active average, excluding paused time) live strictly in server-only `internalPhaseEndsAt` and never trigger room-wide broadcasts to sleeping players.

### 5.3 Server → Client Events

| Event | Audience Scope | Payload | Privacy Rule |
|---|---|---|---|
| `state:snapshot` | Single target socket (unicast for resync/private confirms; looped per player on transitions) | `ClientGameSnapshot` | Always built via `StateProjector` allowlist. Never broadcast identically to all sockets once roles are assigned. |
| `state:progress` | `room:<code>` (coalesced `120 ms` window) | `StateProgressDTO` | Public-only mid-phase progress (`room:ready`, `role:ack`, `day:vote_confirm`) keyed by `phaseVersion`. Zero private/role fields; encoded once per room. |
| `killer:grid_update` | `room:<code>:killers` (living Killers only) | `KillerGridDTO` | Contains current `selections`, `isLocked`, `lockedTargetId`. Immediately cleared & channel pruned after `KILLER_PHASE` or on death. |
| `police:result` | Single Police socket | `{ nightNumber, targetId, targetName, isKiller }` | Never sent to room, Host, or other Police players. |
| `audio:cue` | Current Host socket only | `{ seq, cueId, fallbackText, playerName?, phaseVersion }` | Strictly public phrases only. Zero secret identifiers. |
| `session:superseded` | Old socket of reconnecting player | `{ reason: 'NEW_TAB_CONNECTED' }` | Old socket is immediately disconnected. |
| `error:action` | Single offending socket | `{ code, message }` | Used only for non-ack push errors (e.g., room expired). |

### 5.4 Critical Data Flow Diagrams

#### Flow 1: Room Creation, Mobile-Data Join & Private Role Assignment

```mermaid
sequenceDiagram
    participant H as Playing Host Phone
    participant P as Player Phones (4G/5G/Wi-Fi)
    participant S as Node.js Server (Socket.IO)
    participant Store as InMemoryRoomStore

    H->>S: room:create { displayName: "Aarav" }
    S->>Store: create RoomState (code: "MK7P", status: LOBBY)
    S-->>H: ack { ok: true, roomCode, playerId, sessionToken }
    S-->>H: state:snapshot (LOBBY, isHost: true)

    H->>H: User taps "Test Speaker Audio" (unlocks autoplay)

    P->>S: room:join { roomCode: "MK7P", displayName: "Priya" }
    S->>Store: validate unique name, append PlayerState
    S-->>P: ack { ok: true, playerId, sessionToken }
    S-->>H: state:snapshot (updated roster)
    S-->>P: state:snapshot (updated roster)

    P->>S: room:ready { ready: true }
    S-->>H: state:snapshot (all guests ready)
    H->>S: room:start {}
    S->>S: validate config + crypto.randomInt Fisher-Yates shuffle
    S->>Store: persist secret roles, status: ROLE_REVEAL
    S->>S: join living Killers to socket room "room:MK7P:killers"
    loop Per player (individually projected)
        S-->>H: state:snapshot (me.role ONLY + killerTeam if Killer)
        S-->>P: state:snapshot (me.role ONLY + killerTeam if Killer)
    end
    H->>S: role:ack
    P->>S: role:ack
    S->>S: All ready -> transition to NIGHT_START
    S-->>H: audio:cue { seq: 1, cueId: "NIGHT_FALL" }
```

#### Flow 2: Leak-Proof Night Cycle (`5s` Wake + `30s` Fixed Shared Clock)

```mermaid
sequenceDiagram
    participant H as Host Phone (+ BT Speaker)
    participant K1 as Living Killer 1
    participant K2 as Living Killer 2
    participant D as Doctor (Alive OR Dead)
    participant Pol as Police
    participant S as GameEngine + TimerScheduler

    S->>S: Enter KILLER_PHASE (wakeEnds=+5s, phaseEnds=+35s, v=4)
    S-->>H: audio:cue "KILLERS_WAKE"
    S-->>K1: state:snapshot (phase: KILLER_PHASE, wakeEnds, phaseEnds)
    S-->>K2: state:snapshot (phase: KILLER_PHASE, wakeEnds, phaseEnds)
    S-->>D: state:snapshot (neutral sleeping view, same phaseEnds)
    S-->>Pol: state:snapshot (neutral sleeping view, same phaseEnds)

    Note over K1,K2: 5s Wake Buffer -> Shared 30s Action Clock
    K1->>S: night:killer_select { targetId: "Amit", signal: "POLICE_Q" }
    S-->>K1: killer:grid_update (K1 -> Amit [POLICE_Q])
    S-->>K2: killer:grid_update (K1 -> Amit [POLICE_Q])
    K2->>S: night:killer_select { targetId: "Amit" }
    S->>S: Unanimous match -> lockedTargetId = "Amit" (WAIT for phaseEnds!)
    S-->>K1: killer:grid_update (isLocked: true)
    S-->>K2: killer:grid_update (isLocked: true)

    Note over S: Timer fires at +35s (fixed clock — zero timing leak)
    S->>S: Save resolved killerTarget, WIPE killerSelections & signals
    S-->>H: audio:cue "KILLERS_SLEEP"

    S->>S: Enter DOCTOR_PHASE (ALWAYS runs even if all Doctors dead!)
    S-->>H: audio:cue "DOCTOR_WAKE"
    D->>S: night:doctor_confirm { targetId: "Neha" }
    S->>S: Record doctorSave("Neha") (WAIT for phaseEnds!)
    Note over S: Timer fires at +35s
    S-->>H: audio:cue "DOCTOR_SLEEP"

    S->>S: Enter POLICE_PHASE (ALWAYS runs even if all Police dead!)
    S-->>H: audio:cue "POLICE_WAKE"
    Pol->>S: night:police_confirm { targetId: "K1" }
    S-->>Pol: police:result { targetId: "K1", isKiller: true }
    Note over Pol: Result remains readable until +35s ends
    Note over S: Timer fires at +35s
    S-->>H: audio:cue "POLICE_SLEEP"

    S->>S: Simultaneous Dawn Resolution (kill vs doctorSaves + win check)
    S-->>H: audio:cue "DAWN_WAKE" + "ELIMINATED" / "NOBODY_DIED"
    S-->>K1: state:snapshot (DAY_ANNOUNCEMENT)
    S-->>K2: state:snapshot (DAY_ANNOUNCEMENT)
    S-->>D: state:snapshot (DAY_ANNOUNCEMENT)
    S-->>Pol: state:snapshot (DAY_ANNOUNCEMENT)
```

#### Flow 3: Daytime Voting, Tie Handling & Mid-Phase Reconnect Recovery

```mermaid
sequenceDiagram
    participant P1 as Player 1 (Alive)
    participant P2 as Player 2 (Refreshes Browser)
    participant S as Server (GameEngine + SessionManager)

    S->>S: Enter VOTING (phaseEnds=+60s)
    P1->>S: day:vote_confirm { targetId: "K1" }
    S->>S: Store secret vote (NOT broadcast)
    S-->>P1: ack { ok: true }

    Note over P2: Phone refreshes / switches 4G tower
    P2->>S: room:reconnect { roomCode, playerId, sessionToken }
    S->>S: Verify token (timingSafeEqual), supersede old socket
    S->>S: Re-join "room:MK7P" (+ ":killers" if living Killer)
    S-->>P2: state:snapshot (VOTING, hasVoted: false, phaseEnds)

    P2->>S: day:vote_confirm { targetId: "SKIP" }
    S->>S: All living voted -> VOTE_RESOLUTION
    alt Single player strictly highest (not Skip)
        S->>S: Eliminate player, apply Reveal Mode, run Win Check
    else Skip strictly highest or tied for top
        S->>S: Nobody eliminated -> NIGHT_START
    else 2+ players tied for top (Round 1)
        S->>S: Enter VOTE_TIE_ROUND (RUNOFF or FULL_REVOTE per config)
    else Second tie (Round 2)
        S->>S: Nobody eliminated -> NIGHT_START
    end
```

---

## 06. Game-State Management & Data Model Design

### 6.1 Authoritative Server Types (`packages/shared/src/types.ts`)

```ts
export type Role = 'KILLER' | 'DOCTOR' | 'POLICE' | 'VILLAGER';
export type Team = 'MAFIA' | 'CITY';
export type GameMode = 'CLASSIC' | 'MASKED';
export type TieBreakRule = 'RUNOFF' | 'FULL_REVOTE';
export type KillerSignal = 'POLICE_Q' | 'DOCTOR_Q' | 'DANGEROUS' | 'TRUST_ME';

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

export interface GameConfig {
  killerCount: number;           // >= 1 and < non-killers
  doctorCount: number;           // >= 0
  policeCount: number;           // >= 0
  gameMode: GameMode;            // default: 'CLASSIC'
  tieBreakRule: TieBreakRule;    // default: 'RUNOFF'
  wakeBufferSec: number;         // default: 5
  nightActionSec: number;        // default: 30 (shared across Killer/Doctor/Police)
  discussionSec: number;         // default: 180
  votingSec: number;             // default: 60
  maxPlayers: number;            // [CONFIRMED] default: 20
}

export interface PlayerState {
  id: string;                    // UUID v4
  displayName: string;           // sanitized, 2-20 chars
  normalizedName: string;        // lowercase trimmed for uniqueness check
  sessionTokenHash: string;      // SHA-256 hex of opaque 192-bit token
  isHost: boolean;
  isAlive: boolean;
  isConnected: boolean;
  lastSeenAt: number;
  activeSocketId: string | null;
  role: Role | null;             // server-private until GAME_OVER (or reveal mode)
  team: Team | null;             // server-private
  lobbyReady: boolean;
  isBot?: boolean;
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
  // Ephemeral: WIPED immediately at end of KILLER_PHASE
  killerSelections: Record<string, KillerSelection>;
  killerLockedTargetId: string | null;
  // Committed at end of KILLER_PHASE for dawn resolution
  resolvedKillerTargetId: string | null;
  // Independent per-actor maps (multi-Doctor / multi-Police)
  doctorSaves: Record<string, string>;      // doctorPlayerId -> savedTargetId
  policeChecks: Record<string, string>;     // policePlayerId -> investigatedTargetId
  policeResults: Record<string, { targetId: string; isKiller: boolean }>;
}

export interface ActiveVoteState {
  round: 1 | 2;
  mode: 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE';
  eligibleCandidateIds: string[];           // subset on RUNOFF
  allowSkip: true;                          // [CONFIRMED] always true (including RUNOFF)
  votes: Record<string, string | 'SKIP'>;   // voterPlayerId -> targetId | 'SKIP'
  lastTally: Record<string, number> | null;
  tiedPlayerIds: string[];
}

export interface PublicHistoryEntry {
  kind: 'NIGHT_OUTCOME' | 'DAY_VOTE' | 'GAME_END';
  number: number;                           // night or day index
  eliminatedPlayerId: string | null;
  eliminatedPlayerName: string | null;
  revealedRole?: Role;                      // CLASSIC day vote eliminates a Killer
  voteRound?: 1 | 2;
  voteTally?: Record<string, number>;       // aggregate counts only
}

export interface PrivateNightRecord {
  nightNumber: number;
  killerTargetId: string | null;            // NO killerSelections or signals ever stored!
  savedTargetIds: string[];
  wasSaved: boolean;
  policeInvestigations: Array<{
    policeId: string;
    targetId: string;
    isKiller: boolean;
  }>;
}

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
  roundNumber: number;                      // 1-indexed night/day cycle
  isPaused: boolean;
  pausedByHostDisconnect: boolean;
  pausedRemainingMs: number | null;
  pausedWakeBufferRemainingMs: number | null;
  phaseStartedAt: number | null;
  wakeBufferEndsAt: number | null;          // non-null during KILLER/DOCTOR/POLICE phases
  phaseEndsAt: number | null;
  config: GameConfig;
  players: Record<string, PlayerState>;
  playerOrder: string[];                    // stable display ordering
  night: ActiveNightState | null;
  vote: ActiveVoteState | null;
  publicHistory: PublicHistoryEntry[];
  // Released ONLY inside GAME_OVER summary
  privateNightHistory: PrivateNightRecord[];
  winner: Team | 'HOST_ENDED' | null;
  lastAudioSeq: number;
  lastAudioCue: AudioCueDTO | null;
}
```

### 6.2 Projected Client DTO (`ClientGameSnapshot`)

Clients receive **only** this allowlist object — never raw `RoomState`:

```ts
export interface PublicPlayerDTO {
  id: string;
  displayName: string;
  isHost: boolean;
  isAlive: boolean;
  isConnected: boolean;
  lobbyReady?: boolean;                    // Non-host players in LOBBY only
  roleAcked?: boolean;                      // populated in ROLE_REVEAL only
  revealedRole?: Role;                      // populated per GameMode or GAME_OVER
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
  winner: Team | 'HOST_ENDED';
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
    role: Role | null;                      // null in LOBBY
    team: Team | null;
    fellowKillerIds?: string[];             // ONLY if me.role === 'KILLER'
    hasSubmittedCurrentAction: boolean;     // true after ack / doctor / police / vote submit
  };
  voteContext: {
    round: 1 | 2;
    mode: 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE';
    eligibleCandidateIds: string[];
    allowSkip: true;
    submittedCount: number;                 // count only, never WHO voted for WHOM
    totalLivingCount: number;
    revealedTally: Record<string, number> | null;
  } | null;
  publicHistory: PublicHistoryEntry[];
  gameOver: GameOverSummary | null;         // null until phase === 'GAME_OVER'
}
```

### 6.3 Data Hygiene & Future Persistence Strategy

- **Zero-retention Killer coordination:** `night.killerSelections` and `KillerSignal` chips are deleted via object replacement the instant `KILLER_PHASE` ends. Neither `privateNightHistory` nor `GameOverSummary` ever records who tapped whom or which chip they sent.
- **No database in MVP `[CONFIRMED]`:** All active rooms live in RAM (`InMemoryRoomStore`). A background janitor sweeps rooms where `Date.now() - room.updatedAt > 2 * 60 * 60 * 1000` (2 hours).
- **Optional future client stats:** Completed `GameOverSummary` payloads may optionally be appended to browser `localStorage` in v1.1 without introducing server storage.
- **Future database / Redis swap:** Because `GameEngine` operates on plain JSON-serializable `RoomState` objects through `IRoomStore`, migrating to Redis (for horizontal scaling) or Postgres (for analytics) requires zero rule changes.

---

## 07. Connectivity, Local Network & Offline-First Strategy

### 7.1 Primary Strategy: Single Lightweight HTTPS/WSS Server `[CONFIRMED]`

`PRD.md` v1.0 explicitly rejects browser-hosted local Wi-Fi servers because iOS Safari and Android Chrome cannot open listening TCP/WebSocket sockets, and apartments/cafes often enforce AP isolation, firewalls, or mixed 4G/5G + Wi-Fi usage.

- **Deployment:** One minimal HTTPS/WSS Node.js container (e.g., Fly.io region nearest players, Railway, or Render).
- **Experience:** Host opens the URL, taps **Create Room**, shares code `MK7P`. Friends on **any combination of Wi-Fi, 4G, or 5G** open the same URL and join instantly.
- **Zero cloud bloat:** No cloud databases, no auth providers, no analytics SDKs, no third-party real-time SaaS bills.

### 7.2 Secondary Option: Zero-Internet Local LAN Mode `[RECOMMENDED]`

For camping trips or basements with zero cell signal, the **exact same single Node.js binary** supports local LAN play with zero application code changes:

```bash
# On a laptop connected to a phone hotspot or local Wi-Fi router:
npm run build
HOST=0.0.0.0 PORT=3000 npm start
# Share http://<laptop-lan-ip>:3000 with players on the same Wi-Fi
```

**Important browser caveats on plain `http://192.168.x.x`:**
- **Service Worker & Screen Wake Lock** require a Secure Context (`https://` or `localhost`). On plain HTTP LAN, the app still functions online over the LAN socket, but SW precaching and Wake Lock will gracefully degrade.
- **Bluetooth audio playback** continues to work via user-gesture unlock (`HTMLAudioElement`).
- If full PWA + Wake Lock are required offline, generate a local dev certificate with `mkcert` and pass `TLS_CERT`/`TLS_KEY` env vars to Fastify.

### 7.3 Offline-Resilient PWA Strategy

- **Workbox Service Worker** precaches:
  - HTML/CSS/JS application bundle (`~250 KB` gzipped).
  - All pre-recorded announcement `.mp3` clips (`~400–800 KB` total).
  - Web fonts and icons.
- **Result on flaky indoor 4G:** Audio and UI load instantaneously from local cache; live gameplay requires only `< 1 KB` JSON frames over WebSocket with automatic Socket.IO reconnection.
- **No false offline multiplayer:** If a client loses server connectivity, display a clear subtle connection indicator (`Reconnecting...`) rather than allowing offline client-side rule execution.

---

## 08. Security, Authentication, RBAC & Privacy Architecture

### 8.1 Account-Free Session Authentication

- On `room:create` or `room:join`, the server generates:
  - `playerId`: UUID v4.
  - `sessionToken`: `crypto.randomBytes(24).toString('base64url')` (192 bits of entropy).
- The server stores only `SHA-256(sessionToken)` (`sessionTokenHash`) inside `PlayerState` and verifies incoming tokens using `crypto.timingSafeEqual`.
- The client stores **only** `{ roomCode, playerId, sessionToken }` in `localStorage` — **never** its role, team, or game history.
- Tokens are transmitted inside Socket.IO `auth` payload / event body — **never** inside URL query parameters (only the non-secret `?room=MK7P` convenience code is permitted in URLs).

### 8.2 Server-Side RBAC & Validation Matrix

Every mutating event must pass **all** checks in its row before `GameEngine` runs:

| Event | Token Auth | Host Only | Alive Required | Role Required | Valid Phase(s) | Target Validation |
|---|---|---|---|---|---|---|
| `room:create` | No | No | N/A | None | None | Valid `displayName` |
| `room:join` | No | No | N/A | None | `LOBBY` | Unique name, `< maxPlayers` |
| `room:config_update` | Yes | **Yes** | No | Any | `LOBBY` | Bounds & enum validation |
| `room:kick` | Yes | **Yes** | No | Any | `LOBBY` / paused | Exists, `target !== self` |
| `room:ready` | Yes | No | No | Any | `LOBBY` | Connected guest only |
| `room:start` | Yes | **Yes** | No | Any | `LOBBY` | Everyone connected, all guests ready, `players >= 4`, `K >= 1`, `K < nonK`, `K+D+P <= N` |
| `role:ack` | Yes | No | Yes | Any | `ROLE_REVEAL` | Not already acked (idempotent) |
| `night:killer_select` | Yes | No | **Yes** | `KILLER` | `KILLER_PHASE` (not locked) | Alive, `role !== 'KILLER'` |
| `night:doctor_confirm` | Yes | No | **Yes** | `DOCTOR` | `DOCTOR_PHASE` | Alive (self & repeats allowed), not submitted |
| `night:police_confirm` | Yes | No | **Yes** | `POLICE` | `POLICE_PHASE` | Alive, `target !== self`, not submitted |
| `day:vote_confirm` | Yes | No | **Yes** | Any | `VOTING`, `VOTE_TIE_ROUND` | `'SKIP'` (if allowed) OR alive & `target !== self` & in `eligibleCandidateIds`, not submitted |
| `host:*` controls | Yes | **Yes** | No | Any | Specific phase | Valid phase guard |

### 8.3 Six-Layer Anti-Leak Defense-in-Depth

1. **Zero-Trust Allowlist Projection:** `StateProjector` builds DTOs from empty objects per socket; hidden fields are structurally incapable of leaking via CSS or careless spreading (`{ ...room }`).
2. **Scoped Private Channels:** Only living Killers belong to `room:<code>:killers`. The moment a Killer dies (dawn or vote) or is kicked, `socket.leave('room:<code>:killers')` executes immediately.
3. **Fixed-Clock & Dead-Role Parity:** Every night role phase executes the identical `wakeBuffer + actionDuration` clock even when locked early or when all actors of that role are dead. **No early phase advance, no skipped audio, no "No Doctors left" hint.**
4. **Playing Host Isolation:** `isHost === true` grants **zero** extra read permissions. `HostControlsDrawer` sees only connection status, phase, and timer.
5. **Physical/Screen Privacy:** Inactive, locked, and dead players see an identical low-glare neutral dark `"City is sleeping..."` screen. Player phones emit **zero** night sounds, flashes, or vibrations.
6. **Hardening & Abuse Prevention:**
   - Per-socket rate limit (e.g., max `10` events / `2s` burst for `night:killer_select`, `5` events / `2s` for all other actions).
   - Strict Zod payload validation + HTML escaping (React JSX auto-escapes; never use `dangerouslySetInnerHTML`).
   - CSPRNG Fisher-Yates shuffle (`crypto.randomInt`) for unbiased role distribution.
   - `Helmet` / Fastify security headers + strict CSP + WebSocket `maxHttpBufferSize: 16_384` (16 KB cap).

---

## 09. Audio Management Architecture

### 9.1 Central Speaker Flow `[CONFIRMED]`

- **Only the Playing Host device** subscribes to `audio:cue` events and produces sound via the connected Bluetooth/wired speaker.
- Player phones never request audio permission and never buzz/chime during night phases (prevents positional audio leaks).

### 9.2 Hybrid Playback Pipeline `[RECOMMENDED]`

1. **Pre-recorded `.mp3` clips (primary, precached by Service Worker):**
   - `night_fall.mp3` — *"Night has fallen. Everyone, close your eyes and go to sleep."*
   - `killers_wake.mp3` — *"Killers, wake up."*
   - `killers_sleep.mp3` — *"Killers, go back to sleep."*
   - `doctor_wake.mp3` — *"Doctor, wake up."*
   - `doctor_sleep.mp3` — *"Doctor, go back to sleep."*
   - `police_wake.mp3` — *"Police, wake up."*
   - `police_sleep.mp3` — *"Police, go back to sleep."*
   - `dawn_wake.mp3` — *"Everyone, wake up."*
   - `nobody_died.mp3` — *"Nobody was eliminated last night."*
   - `city_wins.mp3` / `mafia_wins.mp3` — Victory announcements.
   - `chime_soft.mp3` — Subtle phase transition chime (optional toggle).
2. **Dynamic announcements (e.g., eliminated player name):**
   - `[CONFIRMED]` Play `chime_soft.mp3` + Web Speech API (`"Last night, <Name> was eliminated."`), with automatic fallback to chime + large on-screen headline if TTS is unavailable.
3. **Sequential Cue Queue & Deduplication:**
   - `AudioController` maintains a FIFO queue and tracks `lastPlayedSeq`. Duplicate or out-of-order cues (e.g., after Host reconnect) are ignored so stale cues never blast over the live phase.
4. **Autoplay Unlock & Recovery:**
   - Before `room:start`, Host UI requires tapping **Test Speaker Audio**, which plays a brief confirmation tone and unlocks both `AudioContext` and `HTMLAudioElement` playback.
   - If the OS later suspends audio (e.g., Host phone takes a call or Bluetooth reconnects), `AudioController` catches `NotAllowedError` and shows a prominent **"Tap to Resume Audio"** banner without interrupting server state.
5. **Screen Wake Lock:**
   - Request `navigator.wakeLock.request('screen')` on the Host device when entering `ROLE_REVEAL`, re-request on `visibilitychange`, and release cleanly on `GAME_OVER`/unmount.

---

## 10. Failure Handling, Disconnections & Host Recovery

| Failure Scenario | Detection | Deterministic Recovery Behavior |
|---|---|---|
| **Player refreshes browser or drops 4G briefly** | Socket disconnect event (`isConnected = false`, grace retained) | Player remains alive in room. On reconnect, `room:reconnect` verifies token, supersedes stale socket, re-joins private rooms, and pushes exact current snapshot (+ `killer:grid_update` / `police:result` if inside active phase). |
| **Duplicate tab opened by same player** | Valid `room:reconnect` while `activeSocketId !== null` | Newer socket wins; server emits `session:superseded` to old socket and disconnects it cleanly. |
| **Killer disconnects mid-night** | Socket disconnect during `KILLER_PHASE` | `[CONFIRMED]` Remaining Killers keep seeing the grid. Early-lock denominator stays all living Killers; phase waits for the `30s` timer and resolves cleanly at `0:00` by max taps (disconnected Killer's last tap stays counted). |
| **Doctor or Police disconnects mid-night** | Socket disconnect during action phase | Any already-confirmed action remains valid. Unsubmitted action resolves as no-save / skipped. Fixed `5s + 30s` clock finishes normally (zero leak). |
| **Playing Host refreshes browser** | Host socket disconnects & reconnects quickly | Host keeps `isHost = true` via session token; reconnect restores Host Controls + audio queue (no replay of old `seq`). Prompts one-tap audio unlock if browser suspended `AudioContext`. |
| **Playing Host permanently disconnects / phone dies** | Host `isConnected === false` beyond `10s` grace timer | `[CONFIRMED]` Server auto-pauses active countdown (`isPaused = true`, `pausedRemainingMs` preserved) so night announcements aren't missed silently; players see *"Paused — waiting for Host to reconnect"*. When Host returns, Host taps **Resume**. |
| **Host Bluetooth speaker disconnects mid-game** | User notices silence; OS audio routing shifts | Host taps gear icon → **Pause** → reconnects Bluetooth → **Test Audio** → **Resume**. |
| **Server container restarts / deploys** | All clients disconnect; reconnect returns `ROOM_NOT_FOUND` | Because state is in-memory `[CONFIRMED]`, room is lost. Clients display clean `"Game session ended (server restarted)"` screen with quick **Back to Home** button. Mitigate operationally by deploying outside evening play windows. |

---

## 11. Scalability & Performance Considerations

### 11.1 Resource Budget (Per Active 10-Player Room)

| Metric | Estimate | Notes |
|---|---|---|
| **RAM per room** | `~10–20 KB` | Player records, config, public history, ephemeral night/vote maps. |
| **Steady-state CPU** | Negligible (`< 0.1%`) | Event-driven; zero polling loops. One `setTimeout` per room + one 5-min janitor sweep. |
| **Peak bandwidth per room** | `< 5 KB/s` peak (bursts coalesced) | Hybrid fan-out: `state:progress` coalesces rapid `room:ready` / `role:ack` / `day:vote_confirm` taps into 1–2 tiny room-wide packets (~0.1–0.6 KB each) instead of `N × C` full snapshots; Killers send ~300 B `killer:grid_update` only to `:killers`. |
| **State snapshot size** | `~1.5–2.3 KB` JSON | Sent only on transitions, joins, disconnects, pause/resume, game end, and reconnects; hashed JS/CSS bundles served pre-compressed (`.br` / `.gz`, `Vary: Accept-Encoding`), `/sw.js` served `Cache-Control: no-cache`. |

### 11.2 Single-Node Capacity
- One modest container (`512 MB RAM`, `1 shared vCPU`, e.g., Fly.io `shared-cpu-1x` or Railway hobby tier) comfortably hosts **`500+` concurrent active rooms (`5,000+` connected players)** simultaneously with `< 50ms` processing overhead.

### 11.3 Clock Synchronization
- Clients compute `clockOffsetMs = serverTimeMs - Date.now()` on every `state:snapshot` and `ack` response (using midpoint RTT smoothing `(t0 + t1) / 2` on initial connect).
- Countdown UI ticks locally via `requestAnimationFrame` / `250ms` interval against `phaseEndsAt` — zero per-second server timer broadcast storms.

### 11.4 Horizontal Scaling Path (Only If Ever Needed)
If usage ever outgrows a single node:
1. Implement `RedisRoomStore` conforming to `IRoomStore`.
2. Attach `@socket.io/redis-adapter` for cross-instance private room broadcasts (`room:<code>:killers`).
3. Enable sticky sessions on the load balancer or migrate timers to a distributed leader/job queue (BullMQ / Redis keyspace).
4. **Do not** build any of this for MVP — single-node in-memory is drastically simpler and avoids split-brain timer bugs.

---

## 12. Architectural Risks, Trade-Offs, Alternatives & Resolved Decisions

### 12.1 Key Architectural Trade-Offs (ADR Summary)

| Decision | Chosen Option | Alternative Rejected | Trade-Off Accepted |
|---|---|---|---|
| **Networking** | Single hosted HTTPS/WSS Node.js server (plus optional local laptop LAN launch) | Phone-hosted server / WebRTC P2P | Accepts needing basic internet/hotspot in exchange for zero setup friction, mixed 4G/Wi-Fi support, and true server authority. |
| **Storage** | In-memory `Map` behind `IRoomStore` | SQLite / Postgres / Redis | Accepts losing active rooms on a server restart in exchange for zero DB ops, zero migration overhead, and minimal latency. |
| **Real-time transport** | Socket.IO v4 | Raw `ws` / SSE+POST | Slightly larger client bundle (~45 KB) for battle-tested rooms, auto-reconnect, acks, and polling fallback. |
| **Killer coordination** | Ephemeral Live Tap-Consensus Grid + 1-Tap Signal Chips | Persistent text chat + proposal state machine | Less expressive debate in exchange for silent, fast 30s rounds and zero chat-storage/race-condition complexity. |
| **Audio** | Pre-recorded `.mp3` clips + optional TTS | Browser-only Web Speech API | Small ~600 KB precached asset pack in exchange for reliable, identical voices across iOS & Android. |
| **Single-origin serving** | Fastify serves both built React PWA + Socket.IO | Separate Netlify/Vercel frontend + Render backend | Slightly coupled deploys in exchange for zero CORS issues, simpler SSL, and one-command local LAN mode. |

### 12.2 Architectural Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **iOS Safari aggressively suspends background tabs / WebSockets / Audio** | High | High | Wake Lock API on Host; `visibilitychange` triggers instant `room:reconnect` + snapshot sync + audio-unlock banner if suspended. |
| **Free-tier PaaS sleeps idle containers causing 30s join delay** | Medium | Medium | Use an always-on low-cost tier (`$3–$5/mo`) or document warmup ping during playtest phase. |
| **Mobile carrier NAT drops idle WebSocket connections** | Medium | Medium | Tune Socket.IO `pingInterval: 10000`, `pingTimeout: 20000` to keep sockets alive through carrier NAT timeouts. |
| **Race condition: action arrives 50ms before/after `phaseEndsAt`** | Medium | Low | Single-threaded Node.js event loop serializes timer callback vs. socket handler deterministically; check `room.phaseVersion` & `room.phase` atomically. |
| **Accidental secret leakage during future code edits** | Medium | High | Centralize **all** outbound state serialization inside `StateProjector.ts` and add dedicated automated privacy tests asserting zero forbidden keys exist in any projected DTO. |

### 12.3 Resolved Architectural Decisions (Signed Off)

| ID | Topic | Status | Confirmed Decision |
|---|---|---|---|
| **U-01** | **Killer early-lock when 1 Killer is disconnected** | `[CONFIRMED]` | Wait for the `30s` timer — early-lock denominator stays all *living* Killers, and the online Killer's tap wins at `0:00` via max-tap resolution. |
| **U-02** | **Dynamic player-name voice announcements** | `[CONFIRMED]` | Hybrid: pre-recorded `.mp3` for fixed cues + Web Speech API to speak eliminated player names out loud, falling back to chime + on-screen headline if TTS is unavailable. |
| **U-03** | **Prolonged Host disconnect (`>10s`)** | `[CONFIRMED]` | Auto-pause the game until the original Host reconnects. |
| **U-04** | **`Skip` option during Round 2 `RUNOFF`** | `[CONFIRMED]` | Keep **Skip (Vote Nobody)** enabled during Runoff rounds as well. |
| **U-05** | **Hard maximum players per room** | `[CONFIRMED]` | Up to **20 players** per room. |

---

## 13. Recommended Project Folder Structure

`[RECOMMENDED]` Clean npm workspaces monorepo with strict separation of shared protocol contracts, authoritative server engine, and mobile-first React PWA client:

```text
mafia/
├── PRD.md                              # Product Requirements Document (v1.0)
├── ARCHITECTURE.md                     # This System Architecture Document
├── architecture-essential.md           # Condensed Architecture Summary
├── srs.md                              # Formal Software Requirements Specification (v1.0)
├── implementation.md                   # Phased Implementation Blueprint
├── AUDIT_GUIDE.md                      # Reusable Post-Phase Audit Guide
├── audit.md                            # Latest Consistency / Phase Audit Log
├── package.json                        # npm workspaces root scripts (dev/build/start/test)
├── tsconfig.base.json                  # Shared strict TypeScript compiler settings
├── vitest.config.ts                    # Workspace Vitest runner config
├── Dockerfile                          # Multi-stage production container build
├── .env.example                        # PORT, HOST, ROOM_TTL_MS, CORS_ORIGIN, TLS_CERT/KEY
│
├── packages/
│   ├── shared/                         # Pure TypeScript types, constants & Zod schemas
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts                # Barrel exports
│   │       ├── types.ts                # Role, Team, GamePhase, GameConfig, DTO interfaces
│   │       ├── constants.ts            # Defaults, role preset table (4-12), signals, limits
│   │       ├── events.ts               # Socket.IO event name constants & typed EventMaps
│   │       ├── schemas.ts              # Zod validation schemas for all C->S payloads
│   │       └── validation.ts           # Pure config validation helper (shared UI + server)
│   │
│   ├── server/                         # Authoritative Node.js + Fastify + Socket.IO server
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts                # Bootstrap Fastify, static dist/, Socket.IO, SIGTERM
│   │       ├── config.ts               # Typed env loader
│   │       ├── app.ts                  # Fastify instance: Helmet/CSP, /health, static + SPA fallback
│   │       ├── store/
│   │       │   ├── roomStore.ts        # IRoomStore interface
│   │       │   └── inMemoryRoomStore.ts# Map-backed store + TTL eviction
│   │       ├── engine/
│   │       │   ├── gameEngine.ts       # State machine transitions & command handlers
│   │       │   ├── roleAssigner.ts     # crypto.randomInt Fisher-Yates shuffler
│   │       │   ├── nightResolver.ts    # Killer max-tap tie check + simultaneous dawn
│   │       │   ├── voteResolver.ts     # Skip, Runoff, Full Revote & tie detection
│   │       │   └── winChecker.ts       # City / Mafia parity evaluator
│   │       ├── projection/
│   │       │   └── stateProjector.ts   # Zero-trust allowlist DTO builders (security choke point)
│   │       ├── services/
│   │       │   ├── sessionManager.ts   # Room codes, 192-bit tokens, superseding, janitor
│   │       │   ├── timerScheduler.ts   # Shared UTC clock, phaseVersion guards, pause/resume
│   │       │   └── audioCueDispatcher.ts # Host-only public cue emitter + seq numbering
│   │       ├── socket/
│   │       │   ├── socketGateway.ts    # Event wiring, auth checks, acks, room membership
│   │       │   └── rateLimiter.ts      # Per-socket token bucket limiter
│   │       └── utils/
│   │           └── crypto.ts           # Token hashing, timingSafeEqual, room code generator
│   │
│   └── client/                         # React + Vite + Tailwind + PWA frontend
│       ├── package.json
│       ├── index.html
│       ├── vite.config.ts              # Vite + vite-plugin-pwa (Workbox precache config)
│       ├── public/
│       │   ├── icons/                  # PWA manifest icons (192, 512, maskable)
│       │   └── audio/                  # Pre-recorded announcement clips (.mp3)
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
│           ├── main.tsx
│           ├── App.tsx                 # Top-level PhaseRouter & reconnect shell
│           ├── index.css               # Tailwind v4 theme tokens (dark editorial palette)
│           ├── net/
│           │   ├── socketClient.ts     # Singleton Socket.IO client + session storage
│           │   └── clockSync.ts        # Server-offset estimation & countdown hook
│           ├── store/
│           │   └── useGameStore.ts     # Zustand store (snapshot, killerGrid, policeResult)
│           ├── audio/
│           │   ├── audioController.ts  # Clip cache, sequential queue, seq dedup, TTS fallback
│           │   └── wakeLock.ts         # Screen Wake Lock API wrapper
│           ├── components/             # Shared UI primitives
│           │   ├── Button.tsx
│           │   ├── CountdownTimer.tsx
│           │   ├── ConnectionBadge.tsx
│           │   ├── HostControlsDrawer.tsx
│           │   ├── PlayerCard.tsx
│           │   └── WakeBufferGate.tsx  # Shared 5s "Ready to Act" gate
│           └── screens/
│               ├── LandingScreen.tsx
│               ├── LobbyScreen.tsx
│               ├── RoleRevealScreen.tsx
│               ├── SleepingScreen.tsx  # Ultra-dark neutral screen (zero leaks)
│               ├── KillerNightScreen.tsx # Live Tap-Consensus Grid + 1-Tap Signal Chips
│               ├── DoctorNightScreen.tsx
│               ├── PoliceNightScreen.tsx # Action + immediate private result card
│               ├── DayAnnouncementScreen.tsx
│               ├── DiscussionScreen.tsx
│               ├── VotingScreen.tsx    # Candidates + prominent Skip option
│               └── GameOverScreen.tsx  # Summary + Play Again
│
├── scripts/
│   └── generate-placeholder-audio.mjs  # Generates 12 valid placeholder .mp3 files for dev
│
└── tests/
    ├── fixtures/
    │   └── roomFixtures.ts             # Deterministic 4/6/8/12/20-player room builders
    ├── unit/
    │   ├── validation.test.ts          # Config boundary matrix (4–20 players, roles, timers)
    │   ├── roleAssigner.test.ts        # Exact role multiset & distribution integrity
    │   ├── nightResolver.test.ts       # Unanimity, max-tap, tie=no-kill, multi-Doctor save
    │   ├── voteResolver.test.ts        # Skip, Runoff, Full Revote, double-tie
    │   ├── winChecker.test.ts          # All parity edge cases
    │   ├── stateProjector.test.ts      # Exhaustive privacy / forbidden-key leak tests
    │   ├── cryptoAndRateLimit.test.ts  # Token hash/verify, room code alphabet, token bucket
    │   └── gameEngine.test.ts          # Full state transition matrix + invalid guards
    └── integration/
        ├── fullGame.test.ts            # Simulated 8-player Socket.IO game end-to-end
        └── reconnectAndTiming.test.ts  # Fake-timer 5s+30s dead-role & refresh recovery tests
```

---

## 14. Pre-Implementation Checklist

Before starting Milestone 1 scaffolding:
1. [x] Resolved and signed off on **U-01** through **U-05** (Section 12.3).
2. Confirm hosting target (e.g., Fly.io vs. Railway vs. Render) and region nearest your primary playtest group.
3. Prepare or generate the 12 short `.mp3` voice clips listed in `packages/client/public/audio/` (can start with placeholder clips during M1–M2).
4. Start implementation strictly following **Milestone 1** (`packages/shared` + `packages/server` lobby/auth + `packages/client` Landing/Lobby/RoleReveal) with unit tests passing before advancing to M2.
