# Audit Log (`audit.md`)

## Phase 3 — Server Services, Socket.IO Gateway & Fastify Bootstrap (`T3.1`–`T3.6`) (2026-12-28)

### 1. Phase Audit Summary
- **Phase Audited:** Phase 3 — Server Services, Socket.IO Gateway & Fastify Bootstrap (`T3.1`–`T3.6`)
- **Overall Status:** Pass *(All 5 Phase 3 audit items resolved; strict TypeScript build, all 18 C→S and 6 S→C events, plain-HTTP LAN CSP compatibility, cross-room channel isolation, and 120/120 tests pass cleanly)*
- **Completion Score:** 6 / 6 tasks (`T3.1`–`T3.6`) implemented and hardened; `120 / 120` tests passing (`96.34%` Stmts / `91.94%` Branch / `98.55%` Funcs / `96.34%` Lines).

**Fresh Verification Output (Post-Fix):**
- `npm run typecheck`: exit `0`
- `npm run build -w @mafia/shared && npm run build -w @mafia/server`: exit `0`
- `npm run test:coverage`: exit `0` — `13 passed (13)`, `120 passed (120)`, `96.34%` Stmts / `91.94%` Branch / `98.55%` Funcs / `96.34%` Lines (`100%` on `audioCueDispatcher.ts`, `rateLimiter.ts`; `98.07%` on `timerScheduler.ts`; `98.03%` on `sessionManager.ts`; `95.45%` on `app.ts`; `92.78%` Stmts / `100%` Funcs on `socketGateway.ts`; `0%` on `index.ts` CLI entrypoint).
- Event wiring check: `18 / 18` `CLIENT_EVENTS` and `6 / 6` `SERVER_EVENTS` wired.
- `npm audit --omit=dev`: `{"info":0,"low":0,"moderate":2,"high":2,"critical":0,"total":4}` *(unchanged from Phase 1; breaking-major-only upgrades).*

### 2. Missing Implementations
- [x] **Prior-room detachment when an already-bound socket calls `room:create`, `room:join`, or `room:reconnect`:** Added `finalizeDetachedPriorContext()` in [socketGateway.ts](./packages/server/src/socket/socketGateway.ts) and presence sync in [sessionManager.ts](./packages/server/src/services/sessionManager.ts) (`bindSocket`). Leaves prior `room:<code>` and `room:<code>:killers` channels, marks prior player offline, broadcasts snapshot to prior room, and schedules Host disconnect auto-pause when applicable. Failed joins/reconnects leave prior room intact.
- [x] **`try/catch` protection around `TimerScheduler` async callbacks in `SocketGateway`:** Wrapped both `advancePhaseOnTimeout` and Host-disconnect `pauseGame` (`scheduleHostPauseOnDisconnect`) callbacks in `try/catch` with safe structured logging in [socketGateway.ts](./packages/server/src/socket/socketGateway.ts).
- [x] **Gateway & App test coverage for remaining wired paths:** Expanded [socketGateway.test.ts](./tests/unit/socketGateway.test.ts) (`92.78%` Stmts / `100%` Funcs), [app.test.ts](./tests/unit/app.test.ts) (`95.45%` Stmts), and [sessionManager.test.ts](./tests/unit/sessionManager.test.ts) (`98.03%` Stmts / `100%` Funcs) covering cross-room socket switching, `night:doctor_confirm`, `day:vote_confirm`, `host:end_discussion`, `host:restart_lobby`, `host:end_game`, `room:play_again`, `handleRoomEvicted`, timer-driven `advancePhaseOnTimeout`, timer error safety, non-function `ack`, `corsOrigin`, and wired janitor eviction.

### 3. Built Wrong / Deviations from Plan
- [x] **[app.ts](./packages/server/src/app.ts) (`@fastify/helmet` CSP `upgrade-insecure-requests`):** Added `upgradeInsecureRequests: null` to `contentSecurityPolicy.directives` so plain-HTTP zero-internet LAN mode (`http://<lan-ip>:3000` + `ws:`) is not rewritten to HTTPS/WSS by browsers. Regression asserted in [app.test.ts](./tests/unit/app.test.ts).
- [x] **[sessionManager.ts](./packages/server/src/services/sessionManager.ts) (`bindSocket` prior-context cleanup):** Sets `priorPlayer.isConnected = false`, `priorPlayer.lastSeenAt = now`, and saves `priorRoom` when rebinding a socket to a different room/player.
- [x] **[sessionManager.ts](./packages/server/src/services/sessionManager.ts) (`removePlayerFromRoom`):** Defensively clears `activeSocketId = null` and `isConnected = false` (and saves room) when the player still exists in `roomStore`.
- [x] **[app.ts](./packages/server/src/app.ts) (`setNotFoundHandler` for missing `/assets/*` or `/audio/*`):** Returns `404` instead of falling back to `index.html`.

### 4. Orphaned, Unused, or Dead Code
- **No dead files or unreferenced modules found.** Every Phase 1–3 module (`config.ts`, `crypto.ts`, `inMemoryRoomStore.ts`, `gameEngine.ts`, resolvers, `stateProjector.ts`, `timerScheduler.ts`, `sessionManager.ts`, `audioCueDispatcher.ts`, `rateLimiter.ts`, `socketGateway.ts`, `app.ts`, `index.ts`) is wired into the runtime graph.
- **`AudioCueDispatcher.createCue()`** ([audioCueDispatcher.ts](./packages/server/src/services/audioCueDispatcher.ts#L23-L37)) is exercised by unit tests and specified in `implementation.md` `T3.3`, while `gameEngine.ts` creates cues directly during pure state transitions (`effects.audioCues`) and `SocketGateway` emits them via `emitCuesToHost()` (avoiding double `lastAudioSeq` increments). Keep as-is.
- **`index.ts`** ([index.ts](./packages/server/src/index.ts)) is the standalone process entrypoint (`npm start` / `npm run dev`), intentionally excluded from direct import tests.

### 5. Actionable Fix Checklist
- [x] **[P0]** Add `finalizeDetachedPriorContext()` in [socketGateway.ts](./packages/server/src/socket/socketGateway.ts) and update `SessionManager.bindSocket()` to mark prior player offline on cross-room/cross-player rebind.
- [x] **[P0]** Disable Helmet's default `upgrade-insecure-requests` directive (`upgradeInsecureRequests: null`) in [app.ts](./packages/server/src/app.ts) + regression assertion in [app.test.ts](./tests/unit/app.test.ts).
- [x] **[P1]** Wrap `timerScheduler.schedule` and `timerScheduler.scheduleHostDisconnectPause` callbacks in `try/catch` inside [socketGateway.ts](./packages/server/src/socket/socketGateway.ts).
- [x] **[P1]** Expand [socketGateway.test.ts](./tests/unit/socketGateway.test.ts), [app.test.ts](./tests/unit/app.test.ts), and [sessionManager.test.ts](./tests/unit/sessionManager.test.ts) (`96.34%` overall Stmts coverage).
- [x] **[P2]** Defensively clear `activeSocketId`/`isConnected` in `SessionManager.removePlayerFromRoom()` and return `404` for missing `/assets/*` and `/audio/*` paths in [app.ts](./packages/server/src/app.ts).

---

## Phase 2 — Core Domain Engine, State Machine & Zero-Trust Projection (`T2.1`–`T2.5`) (2026-12-28)

### 1. Phase Audit Summary
- **Phase Audited:** Phase 2 — Core Domain Engine, State Machine & Zero-Trust Projection (`T2.1`–`T2.5`)
- **Overall Status:** Pass *(All 9 Phase 2 audit items resolved; strict `NodeNext` + `verbatimModuleSyntax` + `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess` checks pass including `tests/`)*
- **Completion Score:** 5 / 5 tasks (`T2.1`–`T2.5`) implemented and hardened; 81 / 81 unit tests passing (`99.18%` Stmts / `93.93%` Branch / `100%` Funcs / `99.18%` Lines).

**Fresh Verification Output (Post-Fix):**
- `npm run typecheck`: exit `0` (checks `shared`, `server`, `client`, and `tsconfig.test.json`)
- `npm run build -w @mafia/shared && npm run build -w @mafia/server`: exit `0`
- `npm run test:coverage`: exit `0` — `8 passed (8)`, `81 passed (81)`, `99.18%` Stmts / `93.93%` Branch / `100%` Funcs / `99.18%` Lines (`100%` on `nightResolver.ts`, `roleAssigner.ts`, `voteResolver.ts`, `winChecker.ts`; `99.65%` Stmts on `stateProjector.ts`; `98.38%` Stmts / `100%` Funcs on `gameEngine.ts`).

### 2. Missing Implementations
- [x] **Paused active-game kick cleanup of `night` & `vote` state:** `kickPlayer()` in [gameEngine.ts](./packages/server/src/engine/gameEngine.ts) now clears kicked player's `sessionTokenHash`, removes their `killerSelections` and any selections targeting them, clears `killerLockedTargetId` if it targeted them, re-evaluates Killer unanimity + sets `killerGridBroadcast = true` in `KILLER_PHASE`, clears their `doctorSaves`/`policeChecks`/`policeResults`, and removes them from `room.vote.eligibleCandidateIds`, `tiedPlayerIds`, and votes cast by/for them.
- [x] **Round 1 tie vote recording in `publicHistory`:** `runVoteResolution()` in [gameEngine.ts](./packages/server/src/engine/gameEngine.ts) now pushes Round 1's aggregate `DAY_VOTE` entry into `room.publicHistory` before entering `VOTE_TIE_ROUND`.
- [x] **Initial `killerGridBroadcast` on `KILLER_PHASE` entry:** `advanceCurrentPhase()` (`NIGHT_START` → `KILLER_PHASE`) in [gameEngine.ts](./packages/server/src/engine/gameEngine.ts) now sets `effects.killerGridBroadcast = true`.
- [x] **Branch test coverage for `gameEngine.ts` and `stateProjector.ts`:** Expanded [gameEngine.test.ts](./tests/unit/gameEngine.test.ts) (`98.38%` Stmts / `89.77%` Branch / `100%` Funcs), [stateProjector.test.ts](./tests/unit/stateProjector.test.ts) (`99.65%` Stmts / `95.74%` Branch / `100%` Funcs), and [voteResolver.test.ts](./tests/unit/voteResolver.test.ts) (`100%`).

### 3. Built Wrong / Deviations from Plan
- [x] **[stateProjector.ts](./packages/server/src/projection/stateProjector.ts#L58-L64) (`hasSubmittedForPhase` — `KILLER_PHASE`):** Fixed to `room.night !== null && room.night.killerLockedTargetId !== null` so `room.night === null` never returns a false-positive `true`.
- [x] **[gameEngine.ts](./packages/server/src/engine/gameEngine.ts) (`enterGameOver`):** Explicitly sets `room.night = null` and `room.vote = null` on game over.
- [x] **[gameEngine.ts](./packages/server/src/engine/gameEngine.ts) (`resetRoomToLobby` / `playAgain`):** Prunes explicitly kicked players (`p.sessionTokenHash === ''`) from `room.players` and `room.playerOrder` instead of resurrecting them.
- [x] **[gameEngine.ts](./packages/server/src/engine/gameEngine.ts) (`pauseGame` with `byHostDisconnect: true`):** Handles already-paused rooms idempotently, upgrading `pausedByHostDisconnect = true` and broadcasting snapshot once.
- [x] **[gameEngine.ts](./packages/server/src/engine/gameEngine.ts) (`resumeGame`):** Preserves `wakeBufferEndsAt = nowMs` (non-null, elapsed) when resuming night role phases after the wake buffer has already expired.
- [x] **[gameEngine.ts](./packages/server/src/engine/gameEngine.ts) (`EngineResult` & `TimerSpec`):** Aligned `EngineResult` to `{ ok: true; room: RoomState; effects: EngineEffects }` and `TimerSpec` to the discriminated union `{ action: 'SCHEDULE'; phaseVersion: number; durationMs: number } | { action: 'CANCEL'; phaseVersion: number }`.
- [x] **[voteResolver.ts](./packages/server/src/engine/voteResolver.ts#L71-L91) (`createNextTieVote`):** Filters/orders `tiedPlayerIds` by `room.playerOrder` (excluding dead IDs) to prevent vote-arrival ordering leaks.

### 4. Orphaned, Unused, or Dead Code
- None found. All Phase 2 files (`roleAssigner.ts`, `winChecker.ts`, `nightResolver.ts`, `voteResolver.ts`, `stateProjector.ts`, `gameEngine.ts`, `roomFixtures.ts`, and 6 unit test files) are clean with zero unused dependencies or leftover stubs.
- **Expected Phase 2 isolation (awaiting Phase 3 wiring):** `gameEngine.ts` and `stateProjector.ts` (along with Phase 1's `config.ts`, `crypto.ts`, `inMemoryRoomStore.ts`) will be wired into `SessionManager`, `TimerScheduler`, `AudioCueDispatcher`, `SocketGateway`, and `app.ts` in `T3.1`–`T3.6`.

### 5. Actionable Fix Checklist
- [x] **[P0]** Fix [stateProjector.ts](./packages/server/src/projection/stateProjector.ts#L58-L64): `room.night !== null && room.night.killerLockedTargetId !== null`.
- [x] **[P0]** Clean up `room.night` and `room.vote` inside `kickPlayer()` during paused active games, and prune kicked players (`sessionTokenHash === ''`) on `resetRoomToLobby` / `playAgain`.
- [x] **[P1]** Set `room.night = null` and `room.vote = null` in `enterGameOver()`.
- [x] **[P1]** Push Round 1 `DAY_VOTE` tie entry to `room.publicHistory` in `runVoteResolution()` before entering `VOTE_TIE_ROUND`.
- [x] **[P1]** Set `effects.killerGridBroadcast = true` on `NIGHT_START` → `KILLER_PHASE` transition.
- [x] **[P1]** Make `pauseGame(..., { byHostDisconnect: true })` idempotent when already paused, and keep `wakeBufferEndsAt = nowMs` (non-null, elapsed) when resuming night role phases after buffer expiry.
- [x] **[P1]** Align `EngineResult` (`{ ok: true; room: RoomState; effects: EngineEffects }`) and `TimerSpec` discriminated union (`'SCHEDULE' | 'CANCEL'`) with `implementation.md` `T2.5`.
- [x] **[P2]** Order `tiedPlayerIds` by `room.playerOrder` in `createNextTieVote()`.
- [x] **[P2]** Expand `gameEngine.test.ts`, `stateProjector.test.ts`, and `voteResolver.test.ts` (`99.18%` Stmts / `93.93%` Branch / `100%` Funcs).

---

## Phase 1 — Workspace Foundation, Shared Contracts & In-Memory Store (`T1.1`–`T1.4`) (2026-12-28)

### 1. Phase Audit Summary
- **Phase Audited:** Phase 1 — Workspace Foundation, Shared Contracts & In-Memory Store (`T1.1`–`T1.4`)
- **Overall Status:** Pass *(All 6 code/config/test audit items resolved; 100% statement/branch/function/line coverage across all executable files; strict `NodeNext` + `verbatimModuleSyntax` + `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess` checks pass including `tests/`)*
- **Completion Score:** 4 / 4 tasks (`T1.1`–`T1.4`) implemented and hardened; 25 / 25 unit tests passing (`100%` coverage).

**Fresh Verification Output (Post-Fix):**
- `npm run build -w @mafia/shared`: exit `0` (`NodeNext`, `verbatimModuleSyntax: true`)
- `npm run build -w @mafia/server`: exit `0` (`NodeNext`, `verbatimModuleSyntax: true`)
- `npm run typecheck`: exit `0` (checks `shared`, `server`, `client`, and `tsconfig.test.json`)
- `npm run test:coverage`: exit `0` — `2 passed (2)`, `25 passed (25)`, `100%` Stmts / `100%` Branch / `100%` Funcs / `100%` Lines
- `npm audit --omit=dev`: `{"info":0,"low":0,"moderate":2,"high":2,"critical":0,"total":4}` *(remaining advisories require breaking major upgrades: `@fastify/static@11.0.0`, `zod@4.6.7`, plus dev-only `vitest@5.1.2` — intentionally deferred from `--force` to keep versions aligned with `implementation.md` §3.2)*

### 2. Missing Implementations
- [x] **`tests/` included in `npm run typecheck`** — Added [tsconfig.test.json](./tsconfig.test.json) (excluding `demo/**`) and wired into root [package.json](./package.json) `typecheck`.
- [x] **`config.maxPlayers` enforced in `validateGameConfig()`** — Validates `config.maxPlayers` in `[MIN_PLAYERS, MAX_PLAYERS]` and checks `totalPlayers <= Math.min(MAX_PLAYERS, config.maxPlayers)` in [validation.ts](./packages/shared/src/validation.ts).
- [x] **Unicode Bidi / NFKC / raw-length defense in `sanitizeDisplayName` & `displayNameSchema`** — Added `.max(128)` raw cap, `.normalize('NFKC')`, `/[\p{Cc}\p{Cf}]/gu` stripping, multi-space collapsing, and trim in [schemas.ts](./packages/shared/src/schemas.ts).

### 3. Built Wrong / Deviations Resolved
- [x] **[config.ts](./packages/server/src/config.ts):** Added `trimEnvToUndefined` preprocessor across all env fields (`HOST`, `PORT`, `NODE_ENV`, `LOG_LEVEL`, `ROOM_TTL_MS`, `JANITOR_INTERVAL_MS`, `HOST_DISCONNECT_PAUSE_MS`, `CORS_ORIGIN`, `TLS_CERT_PATH`, `TLS_KEY_PATH`) so whitespace/empty strings cleanly fall back to defaults instead of coercing `PORT="   "` to `0` or crashing enum fields.
- [x] **[validation.ts](./packages/shared/src/validation.ts):** Guarded `!Number.isFinite(playerCount)` in `getSuggestedPreset()` to return `ROLE_PRESETS[MIN_PLAYERS]!`.
- [x] **[crypto.ts](./packages/server/src/utils/crypto.ts):** `verifyToken()` hashes directly to a 32-byte `Buffer` (no hex round-trip), uses case-insensitive `/^[0-9a-f]{64}$/i`, and removes the unreachable length-mismatch branch (`100%` coverage).
- [x] **[inMemoryRoomStore.ts](./packages/server/src/store/inMemoryRoomStore.ts):** Normalizes `room.roomCode = key` in both `create()` and `save()`.
- [x] **[package.json](./package.json):** Added `trap 'kill 0' INT TERM;` to root `dev` script.

### 4. Orphaned, Unused, or Dead Code
- [x] Removed unreachable `if (actualBuf.length !== expectedBuf.length)` branch from [crypto.ts](./packages/server/src/utils/crypto.ts).
- [x] Kept `packages/client/src/vite-env.d.ts` (required for Vite / `@mafia/client` `tsc --noEmit`).
- **Expected Phase 1 isolation (awaiting Phase 2–3 wiring):** `config.ts`, `crypto.ts`, `roomStore.ts`, `inMemoryRoomStore.ts`, `events.ts`, `roomConfigUpdateSchema`. `demo/` untouched.

### 5. Actionable Fix Checklist
- [x] **[P0]** Fix `config.ts` env preprocessing + unit tests.
- [x] **[P0]** Guard `getSuggestedPreset(NaN)` & honor `config.maxPlayers` in `validation.ts` + unit tests.
- [x] **[P1]** Harden `sanitizeDisplayName` & `displayNameSchema` in `schemas.ts` + unit tests.
- [x] **[P1]** Streamline `verifyToken` in `crypto.ts` + uppercase hex test (`100%` coverage).
- [x] **[P1]** Enable `verbatimModuleSyntax: true`, `NodeNext` for `shared`/`server`, and `tsconfig.test.json` in `typecheck`.
- [x] **[P2]** Normalize `room.roomCode` in `InMemoryRoomStore.create`/`save` and add `trap 'kill 0' INT TERM` to root `dev` script.
- [ ] **[P2 — Deferred Decision]** Breaking-major dependency upgrades flagged by `npm audit`: `@fastify/static@11.0.0` (high), `zod@4.6.7` (high), and dev-only `vitest@5.1.2` (critical/moderate via `tinypool`/`@vitest/mocker`). Note: `socket.io` / `GameEngine` do not expose directory listing, and Zod schemas bound string/array inputs; decide before production deployment whether to upgrade majors.

### 6. Web-Researched Best Practices Status

| Topic | Industry Best Practice (2025–2026) | Status |
|---|---|---|
| **TS 5.7 + Node 22 Hybrid Monorepo ESM** | `NodeNext` for native Node packages, `Bundler` for Vite client, `verbatimModuleSyntax: true`, typecheck `tests/`. | **Compliant** |
| **Zod + `exactOptionalPropertyTypes: true`** | `.strict()` boundary objects, explicit `\| undefined` mapped types, raw input cap before transform. | **Compliant** |
| **Zod `process.env` Parsing** | Normalize empty/whitespace strings to `undefined` before numeric/enum parsing; fail fast. | **Compliant** |
| **Node.js `node:crypto` Token Auth** | CSPRNG tokens (`randomBytes`), constant-time `timingSafeEqual`, direct digest `Buffer`. | **Compliant** |
| **OWASP / UTS #39 Display Name Sanitization** | `NFKC` normalization + strip `[\p{Cc}\p{Cf}]` + whitespace collapse + length bounds. | **Compliant** |
| **Dependency Security (`npm audit --omit=dev`)** | Resolve high/critical advisories before release. | **Tracked (breaking-only upgrades remain)** |
