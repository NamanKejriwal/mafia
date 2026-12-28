# Audit Log (`audit.md`)

## Phase 5 — Verification Suites, Hardening & Deployment (`T5.1`–`T5.3`) (2026-12-28)

### 1. Phase Audit Summary
- **Phase Audited:** Phase 5 — Merged Track A (`phase5/integration-tests`, `20aded9` → `aa5a739`) & Track B (`origin/phase5/docker-audio-deploy`, `ccede85` → `309efcf`) on `main`
- **Overall Status:** Pass *(All 25 tasks `T1.1`–`T5.3`, spoken `.mp3` clips, `Dockerfile`, container smoke tests, `172/172` tests across `3×` stability runs, and PWA checks pass; only live 6–10 phone Bluetooth speaker playtest remains prior to public launch)*
- **Completion Score:** 3 / 3 tasks (`T5.1`–`T5.3`) verified; `172 / 172` tests passing (`92.33%` Stmts / `91.49%` Branch / `93.39%` Funcs / `92.33%` Lines).

**Fresh Verification Output (Post-Merge & Post-Flake-Fix):**
- `npm run typecheck`: exit `0` (`@mafia/shared`, `@mafia/server`, `@mafia/client`, `tsconfig.test.json`)
- `npm run build`: exit `0` (`dist/sw.js`, `dist/workbox-9c191d2f.js`, `dist/manifest.webmanifest`, `precache 35 entries (746.95 KiB)`)
- `npm run test:coverage`: exit `0` — `20 passed (20)`, `172 passed (172)`, `92.33%` Stmts / `91.49%` Branch / `93.39%` Funcs / `92.33%` Lines
- **3× stability check (`npm test && npm test && npm test`):** `20/20` files, `172/172` tests passed on all 3 consecutive runs with zero open handles.
- **Audio verification:** All 12 `.mp3` files in `packages/client/public/audio/` verified valid `ID3` MP3s (`302,082` bytes / `295.0 KiB` total) and precached in `dist/sw.js`.
- **PWA verification:** `1` `rel="manifest"` link, `0` external font links, all `12` `audio/*.mp3` + `3` `icons/*.png` in `dist/sw.js`.
- **Native production smoke test (`PORT=3105 HOST=127.0.0.1 node packages/server/dist/index.js`):**
  - `GET /health`, `/`, `/?room=MK7P4`, `/audio/night_fall.mp3`, `/sw.js` → all `200 OK` with `x-content-type-options: nosniff` and `referrer-policy: no-referrer`.
  - `SIGTERM` exited cleanly with `{ code: 0, sig: null }`.
- **Docker build & container smoke test (Docker Desktop `29.10.2`, `aarch64`):**
  - `docker build -t mafia-app .`: exit `0` (`31.9s`), image `mafia-app:latest` (`346MB`).
  - `docker exec mafia-smoke id`: `uid=1000(node) gid=1000(node)` (non-root `USER node`).
  - `GET /health`, `/`, `/?room=MK7P4`, `/audio/night_fall.mp3`, `/sw.js` → all `200 OK` with `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, and CSP `default-src 'self'`.
  - WebSocket upgrade + `room:create` round-trip (`socket.io-client`): `ok: true`, `code=6KB3M`, `tokenLen=32`, `/health` reported `activeRooms: 1`.
  - Container `HEALTHCHECK`: transitioned `starting` → `healthy`.
  - `docker stop mafia-smoke` (`SIGTERM`): exited cleanly with code `0`; container removed.

### 2. Missing Implementations / Pending External Verification
- [x] **Docker container build & runtime smoke test (`T5.3`):** Verified end-to-end against `mafia-app:latest` (`346MB`), non-root `node` user, HTTP/headers, WebSocket `room:create`, `HEALTHCHECK` (`healthy`), and graceful `SIGTERM` exit `0`.
- [ ] **Real-device 6–10 phone Bluetooth speaker playtest (`implementation.md` §7.2):** Still required on real iOS Safari + Android Chrome over mixed mobile data + Wi-Fi.

### 3. Built Wrong / Bugs Fixed During Merge Verification
- [x] **[tests/unit/socketGateway.test.ts](./tests/unit/socketGateway.test.ts#L316-L327) (1-in-5 random-Host reconnect flake):** When the Playing Host was randomly dealt `KILLER`, the test superseded `host.socket` with `killerTab2` and then emitted `host:pause` on the disconnected `host.socket`. Fixed by tracking `activeHostSocket`.
- [x] **[tests/integration/reconnectAndTiming.test.ts](./tests/integration/reconnectAndTiming.test.ts#L436-L439) (1-in-5 random-Host reconnect flake):** Same root cause — after `k1` disconnected and reconnected as `k1Recon`, the test awaited `DOCTOR_PHASE` on `host` instead of `hostAfterKiller` (`host === k1 ? k1Recon : host`). Fixed; verified `3×` consecutive green full runs (`172/172`).

### 4. Orphaned, Unused, or Dead Code
- **None found.** Both branches respected strict disjoint ownership (Track A: `tests/**`; Track B: `Dockerfile`, `.dockerignore`, `packages/client/public/audio/*.mp3`).

### 5. Remaining Actionable Checklist
- [x] Merge Track A (`20aded9`) and Track B (`ccede85`) into `main`.
- [x] Fix random-Host reconnect flakes in [socketGateway.test.ts](./tests/unit/socketGateway.test.ts) and [reconnectAndTiming.test.ts](./tests/integration/reconnectAndTiming.test.ts).
- [x] Verify all 12 spoken MP3 clips (`295.0 KiB`), `typecheck`, `build`, `test:coverage` (`172/172`), `3×` stability runs, PWA precache, and native production server smoke test + `SIGTERM`.
- [x] Start Docker Desktop and run `docker build -t mafia-app .` + container `/health` / WebSocket / `SIGTERM` smoke check; marked `T5.3` `[x]` in [implementation.md](./implementation.md).
- [ ] Run live 6–10 phone playtest over mixed mobile data + Wi-Fi paired to a Bluetooth speaker and verify deployment.

---

## Phase 4 — Mobile-First PWA Client, Audio Engine & All 12 Screens (`T4.1`–`T4.7`) (2026-12-28)

### 1. Phase Audit Summary
- **Phase Audited:** Phase 4 — Mobile-First PWA Client, Audio Engine & All 12 Screens (`T4.1`–`T4.7`)
- **Overall Status:** Pass *(All 9 Phase 4 audit checklist items fixed and verified; strict TypeScript build, 18/18 `CLIENT_EVENTS`, 6/6 `SERVER_EVENTS`, 12 precached MP3s, 3 PNG icons, single manifest link, zero external CSP-blocked fonts, and 159/159 unit tests pass cleanly)*
- **Completion Score:** 7 / 7 tasks (`T4.1`–`T4.7`) implemented and hardened; `159 / 159` tests passing (`92.25%` Stmts / `91.02%` Branch / `92.92%` Funcs / `92.25%` Lines).

**Fresh Verification Output (Post-Fix):**
- `npm run typecheck`: exit `0` (`@mafia/shared`, `@mafia/server`, `@mafia/client`, `tsconfig.test.json`)
- `npm run build`: exit `0` (`dist/sw.js`, `dist/workbox-9c191d2f.js`, `dist/manifest.webmanifest`, `precache 35 entries (510.58 KiB)`)
- `npm run test:coverage`: exit `0` — `18 passed (18)`, `159 passed (159)`, `92.25%` Stmts / `91.02%` Branch / `92.92%` Funcs / `92.25%` Lines (`94.23%` on `useGameStore.ts`, `92.92%` on `sessionStorage.ts`, `88.23%` on `wakeLock.ts`, `70.27%` Stmts / `100%` Branch on `clockSync.ts`, `70.13%` Stmts / `90%` Branch on `socketClient.ts`, `67.45%` Stmts / `85.18%` Branch on `audioController.ts`).
- Built PWA check: **exactly 1** `rel="manifest"`, **0** `fonts.googleapis.com` / `fonts.gstatic.com` links, all `12` `audio/*.mp3` + `3` `icons/*.png` present in `dist/` and `dist/sw.js` precache manifest.
- Security hygiene scan: zero `dangerouslySetInnerHTML`, zero `navigator.vibrate`, zero `playStampThud`, strict 3-field allowlist in `sessionStorage.ts`.

### 2. Missing Implementations
- [x] **Proactive audio-unlock recovery prompt on Host mid-game refresh (`SRS-ERR-007`, `T4.3`):** Added a Host lifecycle effect in [App.tsx](./packages/client/src/App.tsx) that proactively sets `audioBlocked = true` whenever `isHost && phase !== null && isActiveMatchPhase(phase) && !audioUnlocked`, so refreshed Hosts see `"Tap to resume audio"` immediately before the next cue fires.
- [x] **In-game display of `actionError` (`T4.4`, `T4.7`):** Added a dismissible in-game error banner inside `<main>` in [App.tsx](./packages/client/src/App.tsx) (hidden on `SleepingScreen`, `LandingScreen`, `LobbyScreen`, and while drawer is open) and inline `role="alert"` error rendering inside [HostControlsDrawer.tsx](./packages/client/src/components/HostControlsDrawer.tsx).
- [x] **Unit test coverage for `socketClient.ts` and `AudioController` extra paths (`T4.2`, `T4.3`):** Added [socketClient.test.ts](./tests/unit/socketClient.test.ts) (`6` tests: all 15 `ErrorCode` mappings, `emitAck` midpoint RTT & 10s timeout, snapshot/grid/police/Host-only audio routing, `session:superseded` preserving `localStorage`, and `error:action`) and expanded [audioController.test.ts](./tests/unit/audioController.test.ts) (`16` tests including `awaitMediaElementPlayback`).

### 3. Built Wrong / Deviations from Plan
- [x] **[P0] [audioController.ts](./packages/client/src/audio/audioController.ts) (`playClip` playback end awaiting):** Exported `awaitMediaElementPlayback(el, timeoutMs = 10_000)` and awaited it after `await el.play()` in `createBrowserAudioDeps().playClip()` so queued announcements and pre-chimes play strictly sequentially without overlapping (`SRS-FR-038`).
- [x] **[P0] [App.tsx](./packages/client/src/App.tsx) (`handleBackHome` on Superseded Tab):** Parameterized `handleBackHome({ clearStoredSession })`; the Superseded overlay passes `{ clearStoredSession: false }`, resetting local state and staying disconnected without clearing the newer tab's shared `localStorage` session or auto-reconnecting to supersede it back.
- [x] **[P0] [LobbyScreen.tsx](./packages/client/src/screens/LobbyScreen.tsx) (Timer `<input type="number">` multi-digit editing):** Added `timerDrafts` string state + `focusedTimer` tracking synced from `config` when unfocused; commits clamped values via `room:config_update` only on `blur` or `Enter` when changed.
- [x] **[P1] [KillerNightScreen.tsx](./packages/client/src/screens/KillerNightScreen.tsx), [DoctorNightScreen.tsx](./packages/client/src/screens/DoctorNightScreen.tsx), [PoliceNightScreen.tsx](./packages/client/src/screens/PoliceNightScreen.tsx), [VotingScreen.tsx](./packages/client/src/screens/VotingScreen.tsx):** Keyed local UI resets off `[roundNumber, phase]` (plus `voteRound` for voting) instead of `phaseVersion` so Host Pause/Resume never kicks players back to `WakeBufferGate` or clears active selections.
- [x] **[P1] [KillerNightScreen.tsx](./packages/client/src/screens/KillerNightScreen.tsx) (Optimistic Killer pick flicker):** Added monotonic `pendingSeqRef` request tracking and matched server echo `(targetId, signal)` (or `isLocked`) before clearing `optimisticPick`, ignoring stale ack responses.
- [x] **[P1] [RoleRevealScreen.tsx](./packages/client/src/screens/RoleRevealScreen.tsx) (250ms hold threshold):** Added `HOLD_THRESHOLD_MS = 250` timer (cleaned up on release/cancel/leave/unmount) so quick taps snap masked at `0ms`, trigger `.animate-shake-x` `"Keep your finger pressed down to peek."`, and do not prematurely unlock **Ready**.
- [x] **[P1] [RoomCodeInput.tsx](./packages/client/src/components/RoomCodeInput.tsx) & [LandingScreen.tsx](./packages/client/src/screens/LandingScreen.tsx):** Preserved interior blank slots on middle-cell delete using space placeholders (trimmed on the right only), required `!roomCode.includes(' ')` for `canSubmit`, and scoped `hasError` shaking strictly to room-code errors (`ROOM_NOT_FOUND`, `ROOM_FULL`, `GAME_ALREADY_STARTED`, invalid length).
- [x] **[P1] [App.tsx](./packages/client/src/App.tsx), [HostControlsDrawer.tsx](./packages/client/src/components/HostControlsDrawer.tsx), [ConnectionBadge.tsx](./packages/client/src/components/ConnectionBadge.tsx):** Switched `fixed` positioning to `absolute` inside `<main className="relative h-dvh w-full max-w-[430px] overflow-hidden">` so all overlays, drawer, badge, audio banner, and the SleepingScreen Host trigger remain framed within the centered `430px` column on desktop.
- [x] **[P1] [index.html](./packages/client/index.html):** Removed duplicate manual `<link rel="manifest">` (`vite-plugin-pwa` injects it once).
- [x] **[P2] [App.tsx](./packages/client/src/App.tsx) & [DayAnnouncementScreen.tsx](./packages/client/src/screens/DayAnnouncementScreen.tsx):** Added `resuming` loading state and error handling on Paused overlay **Resume game**, and replaced hardcoded `5` with `DAY_ANNOUNCEMENT_MS / 1000`.
- [x] **[P2] [index.html](./packages/client/index.html) (External Google Fonts under strict `'self'` CSP):** Removed external `fonts.googleapis.com` / `fonts.gstatic.com` `<link>` tags so production emits zero CSP violations while falling back cleanly to the editorial font stacks in `index.css`. *(Optional self-hosted `.woff2` fonts can be added in Phase 5 / Track B.)*

### 4. Orphaned, Unused, or Dead Code
- [x] Removed unused `SESSION_STORAGE_KEY` re-export from [socketClient.ts](./packages/client/src/net/socketClient.ts).
- [x] `RoleRevealScreen.tsx` quick-tap hint branch is now live via the `250ms` hold threshold.
- **No orphaned files found.**

### 5. Actionable Fix Checklist
- [x] **[P0]** Fix [audioController.ts](./packages/client/src/audio/audioController.ts) `createBrowserAudioDeps().playClip` to await `'ended'`/`'error'` with a safety timeout.
- [x] **[P0]** Fix [App.tsx](./packages/client/src/App.tsx) Superseded overlay **Back to home** to preserve shared `localStorage` and stay disconnected.
- [x] **[P0]** Fix [LobbyScreen.tsx](./packages/client/src/screens/LobbyScreen.tsx) timer inputs with local string draft state + blur/Enter clamped commit.
- [x] **[P1]** Key night/voting screen local resets off `[roundNumber, phase]` (and `voteRound`) instead of `phaseVersion`.
- [x] **[P1]** Guard optimistic Killer picks in [KillerNightScreen.tsx](./packages/client/src/screens/KillerNightScreen.tsx) with `pendingSeqRef` + exact echo matching.
- [x] **[P1]** Implement `250ms` hold duration threshold in [RoleRevealScreen.tsx](./packages/client/src/screens/RoleRevealScreen.tsx).
- [x] **[P1]** Proactively prompt Host audio unlock on mid-game refresh (`SRS-ERR-007`), surface `actionError` in-game & inside `HostControlsDrawer`, and add `resuming` state/error handling on Paused **Resume game**.
- [x] **[P1]** Fix `RoomCodeInput` interior delete & `LandingScreen` error scoping; switch overlays/drawer/badge to `absolute` inside `<main>`; remove duplicate `<link rel="manifest">` and external font links in [index.html](./packages/client/index.html).
- [x] **[P2]** Use `DAY_ANNOUNCEMENT_MS / 1000` in [DayAnnouncementScreen.tsx](./packages/client/src/screens/DayAnnouncementScreen.tsx), remove unused re-export, and add [socketClient.test.ts](./tests/unit/socketClient.test.ts) + expand [audioController.test.ts](./tests/unit/audioController.test.ts) (`159 / 159` passing).

---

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
