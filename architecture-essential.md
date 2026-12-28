# MAFIA — Essential System Architecture

Condensed technical summary of [ARCHITECTURE.md](./ARCHITECTURE.md) (v1.0, Approved) and [PRD.md](./PRD.md) (v1.0). Read the full documents for Mermaid sequence diagrams, complete TypeScript interfaces, risk register, and ADR trade-offs.

---

## 1. Topology & Tech Stack

**Runtime:** Single authoritative **Node.js 22 + Fastify + Socket.IO v4** server serving a compiled **React 19 + TypeScript (strict) + Vite + Tailwind v4 + Zustand + Workbox PWA** from one origin.
- **Primary mode:** Hosted single-container HTTPS/WSS server (works across mixed mobile data 4G/5G and Wi-Fi).
- **Optional zero-internet LAN mode:** Run the same build on a laptop hotspot (`HOST=0.0.0.0 PORT=3000 npm start`). Note: plain `http://` disables Service Worker precaching and Wake Lock unless wrapped in local TLS (`mkcert`).
- **Validation & testing:** `Zod` runtime schemas on all inbound events; `Vitest` (unit + fake-timer `5s+30s` + Socket.IO integration tests).
- **Storage:** In-memory `Map<RoomCode, RoomState>` behind `IRoomStore` (2h idle TTL janitor). Zero SQL/Redis/audit DBs in MVP.

### Core Server Components (`packages/server`)
- **`SocketGateway`** — Handshake auth, Zod validation, per-socket token-bucket rate limiter, private room membership (`room:<code>`, `room:<code>:killers`), uniform ack responses.
- **`SessionManager`** — Unambiguous 5-char room codes, 192-bit opaque `sessionToken` (`SHA-256` hashed), duplicate-tab superseding, disconnect tracking, TTL janitor.
- **`GameEngine`** — Pure state machine: config validation, `crypto.randomInt` Fisher-Yates shuffle, Killer grid/lock/max-tap resolver, independent multi-Doctor/Police, simultaneous dawn resolver, voting/Skip/tie resolver, win checker.
- **`TimerScheduler`** — Authoritative UTC timestamps (`phaseStartedAt`, `wakeBufferEndsAt`, `phaseEndsAt`, `pausedRemainingMs`) + monotonic `phaseVersion` guard against stale callbacks.
- **`StateProjector`** — Security choke point. Constructs **every** outbound snapshot via explicit allowlist.
- **`AudioCueDispatcher`** — Emits strictly public `audio:cue` events with monotonic `seq` to the Host socket only.
- **`IRoomStore` / `InMemoryRoomStore`** — Repository abstraction enabling future Redis swap without changing `GameEngine`.

### Core Client Components (`packages/client`)
- **`SocketClient` + `ClockSync`** — Auto-reconnect with token, midpoint RTT `clockOffsetMs = serverTimeMs - Date.now()`, local countdown ticking against `phaseEndsAt`.
- **`useGameStore` (Zustand)** — Holds latest `ClientGameSnapshot`, ephemeral `killerGrid` / `policeResult` (cleared on phase exit), and local audio prefs.
- **`AudioController` + `WakeLock`** — Preloaded `.mp3` clip cache, FIFO cue queue with `seq` dedup, Web Speech API name fallback, Screen Wake Lock with `visibilitychange` re-acquire.
- **`PhaseRouter` + `HostControlsDrawer`** — Screen switch driven strictly by `snapshot.phase`, `me.isAlive`, `me.role`. Host drawer exposes Pause/Resume/Kick/End/Restart with zero secret data.

---

## 2. Non-Negotiable Invariants

1. **Server-only mutations:** Only `GameEngine` mutates `RoomState`. Clients never calculate next phase, win checks, or vote tallies.
2. **Allowlist-only projection:** Every outbound `state:snapshot` is built from scratch in `StateProjector.projectRoomForPlayer(room, playerId)`. Never spread raw `RoomState`.
3. **Playing Host isolation:** Host is a normal player with a secret role and zero extra read privileges.
4. **Anti-timing-leak fixed clock:** `KILLER_PHASE`, `DOCTOR_PHASE`, and `POLICE_PHASE` always run the full `5s` wake + `30s` action (`35s`). **Dead Doctor/Police are never skipped.** Early locks wait silently until `phaseEndsAt`.
5. **Channel pruning & zero Killer history:** Living Killers leave `room:<code>:killers` immediately on death/kick. `night.killerSelections` and chips are wiped at the end of `KILLER_PHASE` and never recorded in history or `GAME_OVER`.
6. **Client storage hygiene:** Persist **only** `{ roomCode, playerId, sessionToken }` in `localStorage` — never role, team, or history. No tokens/roles in URLs (only `?room=CODE`).
7. **MVP boundaries:** No SQLite/Postgres/Redis, no phone-hosted LAN server or WebRTC P2P, no Killer free-text chat or proposal mutexes, no non-playing Host dashboard, no player-phone sounds/haptics/role-colored UI at night.

---

## 3. State Machine & Confirmed Rules (incl. U-01–U-05)

```text
LOBBY
  └─(room:start)─> ROLE_REVEAL
                     └─(all role:ack | force_advance)─> NIGHT_START
                                                          └─> KILLER_PHASE (5s+30s fixed)
                                                                └─> DOCTOR_PHASE (5s+30s fixed, never skipped)
                                                                      └─> POLICE_PHASE (5s+30s fixed, never skipped)
                                                                            └─> NIGHT_RESOLUTION
                                                                                  ├─(win)─> GAME_OVER ─(play_again)─> LOBBY
                                                                                  └─(continue)─> DAY_ANNOUNCEMENT
                                                                                                   └─> DISCUSSION (Host pause/end early)
                                                                                                         └─> VOTING (60s | all voted)
                                                                                                               └─> VOTE_RESOLUTION
                                                                                                                     ├─(1st tie)─> VOTE_TIE_ROUND ─> VOTE_RESOLUTION
                                                                                                                     ├─(win)─> GAME_OVER
                                                                                                                     └─(continue)─> NIGHT_START
```

- **Lobby & Config:** 5-char code (`23456789ABCDEFGHJKLMNPQRSTUVWXYZ`), self-join only, unique case-insensitive `displayName` (2–20 chars). `4 <= players <= 20` **(U-05)**, `killers >= 1`, `killers < nonKillers`, `K+D+P <= players`. Reveal modes: `CLASSIC` (default), `ROLE_REVEAL`, `KILLER_REVEAL`.
- **Killers:** Live Tap-Consensus Grid of living non-Killers + 4 optional 1-tap chips (`POLICE_Q`, `DOCTOR_Q`, `DANGEROUS`, `TRUST_ME`). No Captain. Early lock requires all **living** Killers to match **(U-01: disconnected living Killer remains in denominator)**. At `0:00`, strict max taps wins; tie or 0 taps = no kill.
- **Doctors:** Multiple Doctors act **independently** inside the same `30s` window (picks hidden from each other). Self-save and consecutive same-target saves allowed indefinitely.
- **Police:** Multiple Police act **independently**; no self-check. Private `police:result` emits immediately on confirm and stays readable until `phaseEndsAt`.
- **Dawn:** Simultaneous resolution (Killer target dies unless saved by any living Doctor; killed Police still receives their check).
- **Day Voting:** 1 locked private vote per living player (no self/dead vote). **`SKIP` always enabled, including Runoff (U-04).** `SKIP` strictly highest or tied for top = no kill. First player tie runs `RUNOFF` (default: tied players + `SKIP`) or `FULL_REVOTE`; second tie = no kill.
- **Win Checks (after dawn & vote):** City wins if `livingKillers === 0`; Mafia wins if `livingKillers >= livingNonKillers`.

---

## 4. Core State & DTO Shapes

| Model | Audience | Key Fields |
|---|---|---|
| **`RoomState`** | Server only | `roomCode`, `matchStartedAt`, `phase`, `phaseVersion`, `roundNumber`, `isPaused`, `pausedByHostDisconnect`, `pausedRemainingMs`, `phaseStartedAt`, `wakeBufferEndsAt`, `phaseEndsAt`, `config`, `players` (`sessionTokenHash`, `role`, `team`, `activeSocketId`), `night` (`killerSelections` ephemeral, `resolvedKillerTargetId`, `doctorSaves`, `policeChecks`, `policeResults`), `vote` (`round`, `mode`, `eligibleCandidateIds`, `allowSkip: true`, `votes`), `publicHistory`, `privateNightHistory`, `winner`, `lastAudioSeq`, `lastAudioCue`. |
| **`ClientGameSnapshot`** | Per-socket allowlist | `roomCode`, `serverTimeMs`, `phase`, `phaseVersion`, `roundNumber`, `isPaused`, `pausedByHostDisconnect`, timestamps, `config`, `players[]` (reveal per mode), `me` (`role`, `team`, `fellowKillerIds` if Killer, `hasSubmittedCurrentAction`), `voteContext` (counts only), `publicHistory`, `gameOver` (null until `GAME_OVER`; no Killer taps/chips). Paired w/ `KillerGridDTO`, `PoliceResultDTO`, `AudioCueDTO`. |

---

## 5. WebSocket Event Contract

HTTP routes: `GET /health` → `200 { status: 'ok', uptimeSec, activeRooms }`; SPA `index.html` fallback for non-WS/non-asset GETs (`?room=CODE`).
Uniform C→S ack: `{ ok: true, serverTimeMs, data? } | { ok: false, code, message, serverTimeMs }` (incl. `ROOM_FULL`).

### Client → Server

| Event | Guard | Purpose / Payload |
|---|---|---|
| `room:create` | Public | `{ displayName }` → `{ roomCode, playerId, sessionToken }` (Playing Host) |
| `room:join` | Public, `LOBBY` | `{ roomCode, displayName }` → `{ roomCode, playerId, sessionToken }` (`NAME_TAKEN`/`ROOM_FULL`) |
| `room:reconnect` | Token | `{ roomCode, playerId, sessionToken }` → supersedes old socket, re-joins rooms |
| `room:config_update` | Host, `LOBBY` | `Partial<GameConfig>` |
| `room:kick` | Host, `LOBBY`/paused | `{ targetPlayerId }` (not self) |
| `room:start` | Host, `LOBBY` | Validates config, assigns roles, joins Killers to `room:<code>:killers` |
| `room:play_again` | Host, `GAME_OVER` | Resets match, keeps connected players & config |
| `role:ack` | Living, `ROLE_REVEAL` | Idempotent ready acknowledgement |
| `night:killer_select` | Living `KILLER`, `KILLER_PHASE` | `{ targetId, signal? }` (alive non-Killer); broadcasts `killer:grid_update` |
| `night:doctor_confirm` | Living `DOCTOR`, `DOCTOR_PHASE` | `{ targetId }` (alive, self/repeats ok); locked |
| `night:police_confirm` | Living `POLICE`, `POLICE_PHASE` | `{ targetId }` (alive non-self); locked → private `police:result` |
| `day:vote_confirm` | Living, `VOTING`/`VOTE_TIE_ROUND` | `{ targetId \| 'SKIP' }`; locked, checks `eligibleCandidateIds` on Runoff |
| `host:pause` / `host:resume` | Host | Freezes/restores `pausedRemainingMs` and shifts `phaseEndsAt` |
| `host:end_discussion` | Host, `DISCUSSION` | Advances straight to `VOTING` |
| `host:force_advance` | Host | Unblocks stalled `ROLE_REVEAL` / `DAY_ANNOUNCEMENT` / paused phase |
| `host:restart_lobby` / `host:end_game` | Host, active | Returns to `LOBBY` or ends match (`winner: 'HOST_ENDED'`) |

### Server → Client

| Event | Audience | Payload / Notes |
|---|---|---|
| `state:snapshot` | Single socket | Projected `ClientGameSnapshot` (never shared broadcast post-lobby) |
| `killer:grid_update` | `room:<code>:killers` | Live `selections`, `isLocked`, `lockedTargetId` |
| `police:result` | Single Police socket | `{ nightNumber, targetId, targetName, isKiller }` |
| `audio:cue` | Host socket only | Public `{ seq, cueId, fallbackText, playerName?, phaseVersion }` |
| `session:superseded` | Displaced old socket | Cleanly disconnects stale tab |
| `error:action` | Single socket | Non-ack push error (e.g., expired room) |

---

## 6. Security, Audio & Failure Recovery

- **Auth & hardening:** 192-bit `sessionToken` (`SHA-256` stored, `timingSafeEqual` verify); Zod validation on every event; token-bucket rate limit (`10/2s` Killer taps, `5/2s` others); `maxHttpBufferSize: 16_384`; `crypto.randomInt` shuffle; strict CSP.
- **Audio (Host-only Bluetooth speaker):** Mandatory pre-game `Test Speaker Audio` unlock. Workbox-precached `.mp3` clips for fixed cues + Web Speech API for eliminated player names with chime + headline fallback **(U-02)**. FIFO queue deduplicated by `cue.seq`; Screen Wake Lock on Host + `"Tap to Resume Audio"` recovery banner on `NotAllowedError`.
- **Recovery:** Brief drops/refreshes recover via `room:reconnect`. Duplicate valid tabs kick older tab via `session:superseded`. Disconnected Killer keeps last tap for `0:00`; disconnected Doctor/Police simply skip their action. Host offline `>10s` **auto-pauses** active timer until Host returns **(U-03)**. Server restart clears RAM rooms (`ROOM_NOT_FOUND` → graceful reset screen).

---

## 7. Folder Structure & Default Constants

```text
packages/shared/src/     # types.ts, constants.ts, events.ts, schemas.ts, validation.ts
packages/server/src/     # index.ts, config.ts, app.ts, store/, engine/, projection/, services/, socket/, utils/
packages/client/
  public/audio/          # 12 precached .mp3 clips (Workbox)
  src/                   # net/, store/, audio/, components/, screens/
tests/
  fixtures/              # Deterministic 4/6/8/12/20-player room builders
  unit/                  # validation, roleAssigner, nightResolver, voteResolver, winChecker, stateProjector, cryptoAndRateLimit, gameEngine
  integration/           # fullGame (8-player Socket.IO), reconnectAndTiming (fake-timer 5s+30s)
```

**Capacity & Tuning:** ~10–20 KB RAM/room (`500+` concurrent rooms on 512 MB Node.js); `< 2 KB/s` peak bandwidth/room; Socket.IO `pingInterval: 10000`, `pingTimeout: 20000`.
**Defaults:** `WAKE_BUFFER_SEC = 5`, `NIGHT_ACTION_SEC = 30`, `DISCUSSION_SEC = 180`, `VOTING_SEC = 60`, `HOST_DISCONNECT_PAUSE_MS = 10_000`, `ROOM_TTL_MS = 7_200_000`, `MAX_PLAYERS = 20`, `WS_MAX_BUFFER = 16_384`.
