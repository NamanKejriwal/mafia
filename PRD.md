# Product Requirements Document
**MAFIA · Version 1.0 · Product Specification**

---

## 01. Document Control

| Field | Value |
|---|---|
| **Product Name** | MAFIA — Digital Godfather for In-Person Play |
| **Document Version** | 1.0 (supersedes Draft v2.0) |
| **Status** | Approved — Ready for Architecture & Implementation |
| **Last Updated** | 2026-12-28 |
| **Platform** | Mobile-first Progressive Web App (PWA) |
| **Connectivity Model** | Hosted HTTPS/WSS relay server (works on mobile data & Wi-Fi) |
| **Stakeholders** | Product Owner, Engineering / AI Coding Agent, In-Person Playtest Groups |

### Change History

| Version | Date | Author | Summary of Changes |
|---|---|---|---|
| Draft v2.0 | Prior | Product Owner | Initial complete concept with local LAN server, SQLite, killer text chat, proposal locks, non-playing host dashboard, and variable role timers. |
| **1.0** | 2026-12-28 | Product Owner & Design Review | Post-brainstorm finalized baseline: hosted WebSocket server (mobile data + Wi-Fi), in-memory room state, Playing Host, room-code self-join, dead roles never skipped, fixed shared-clock `5s` wake buffer + `30s` action timer for every night role, Killer Live Tap-Consensus Grid + 1-Tap Signal Chips (max-tap timeout, tie = no kill), independent multi-Doctor/multi-Police, consecutive Doctor saves allowed, Skip/Abstain vote, configurable tie rule (Runoff vs. Full Revote). |

---

## 02. Executive Summary

**MAFIA** is a mobile-first Progressive Web App that completely automates the human **Godfather (Moderator)** role in the traditional face-to-face Mafia party game so that every friend in the room gets to play.

Players gather physically in the same room and join a shared game session on their individual phones using a room code created by the Host. A lightweight hosted WebSocket server coordinates the authoritative game state over **mobile data or Wi-Fi**—eliminating local LAN setup, firewalls, and router isolation issues. The Host is a normal participating player who pairs their phone to a Bluetooth speaker for central, public audio announcements while every player uses their own phone strictly for secret roles, night actions, and private voting.

The application handles room setup, random role assignment, leak-proof nighttime phases, silent Killer coordination, Doctor protection, Police investigation, simultaneous dawn resolution, daytime timers, private voting (with Skip and tie handling), role reveal modes, win-condition evaluation, and end-of-game summaries.

---

## 03. Product Vision & Objectives

### Vision
> *"The technology should disappear into the background. Players should feel like they are playing traditional face-to-face Mafia with a smarter, fairer, faster, and completely leak-proof Game Master."*

### Core Product Principles
1. **Preserve traditional social deduction:** All accusations, bluffs, alliances, and defenses happen verbally, face-to-face.
2. **Automate the Godfather completely:** Nobody has to sit out just to moderate.
3. **Zero information or timing leaks:** Never reveal hidden roles, actions, dead-role status, or surviving Killer counts through silence, audio cues, UI state, or phase duration.
4. **Silent, fast nighttime play:** Fixed shared clocks and tap-based coordination minimize typing noise, screen glow, and waiting time.
5. **Works out of the box:** Players open a link, enter the Host's room code, and play over mobile data or Wi-Fi with zero accounts or downloads.
6. **Resilient to party chaos:** Browser refreshes, brief network drops, and locked phones recover cleanly without ruining the round.

### Measurable Objectives (Success Metrics)
- **Onboarding time:** A new group of 8 friends joins and sees their secret roles in `< 90 seconds` from opening the app.
- **Night pacing:** One complete night cycle (Wake → Killers → Doctor → Police → Dawn) finishes predictably in `~110 seconds` regardless of deaths or debate.
- **Information leakage:** `0` confirmed secret-state broadcasts or timing tells across test games in Classic Mode.
- **Recovery rate:** `100%` of simulated single-player browser refreshes recover the player's exact private state and active phase timer within `3 seconds`.
- **Reliability:** Playable through `5+` consecutive games in the same session with zero server crashes or stuck phases.

### Non-Goals
This product is **not** an online remote multiplayer game. The following are explicitly out of scope:
- Public matchmaking, open lobbies, or online player discovery.
- Remote internet-only opponents or built-in voice/video chat.
- User accounts, passwords, OAuth, or friend graphs.
- Free-form general messaging or persistent social feeds.
- Camera-based eye tracking or automated anti-peeking computer vision.

---

## 04. Target Users & Personas

| Persona | Role in the Room | Primary Needs |
|---|---|---|
| **Playing Host** | Friend who creates the room, configures rules, pairs their phone to a Bluetooth speaker, **and plays as a normal player** with a secret role. | Fast room setup, reliable Bluetooth audio test, one-tap room code sharing, and an unobtrusive `Host Controls` menu (Pause, Resume, Kick, End/Restart) that never exposes secrets. |
| **Killer (Mafia)** | Member of the Mafia team trying to eliminate non-Killers until parity. | Silent, fast coordination with fellow living Killers via live tap markers and 1-tap signal chips inside a 30-second window. |
| **Doctor** | City protector who saves one living player each night (including themselves, consecutively if desired). | Simple single-tap protection selection, clear lock confirmation, and freedom to guard key revealed allies every night. |
| **Police** | City investigator who checks whether one living player is a Killer. | Private investigation flow that immediately displays `Killer` or `Not a Killer` with enough time left on the fixed clock to read it calmly. |
| **Villager** | Core City player with no nighttime action. | Neutral nighttime screen (no leaks), clear discussion timer, face-to-face deduction, and private voting (including a Skip option). |

---

## 05. Scope & Feature Requirements

### In-Scope (MVP v1.0)
- Host room creation with short alphanumeric room code (e.g., 4–6 chars) and copy/share support.
- Player self-join via room code and unique display name (no accounts).
- Configurable role counts (Killers, Doctors, Police; Villagers auto-calculated) with suggested presets by player count.
- Configurable timers (discussion, voting, night defaults), game mode (Classic or Masked), and vote tie-break rule (Runoff vs. Full Revote).
- Server-side random role assignment and private reveal with ready confirmation.
- Pre-game Host audio permission check and test clip playback.
- Centralized public audio announcements (Web Speech API + pre-recorded clip fallback) played on Host's connected speaker.
- Fixed shared-clock night cycle (`5s` Wake/Ready buffer + `30s` action screen per role group) with dead roles still announced.
- Killer Live Tap-Consensus Grid + 1-Tap Signal Chips (`Police?`, `Doctor?`, `Dangerous`, `Trust me`) with early unanimous lock and max-tap timeout resolution.
- Independent simultaneous actions for multiple Doctors and multiple Police.
- Simultaneous dawn resolution and daytime casualty announcement honoring the selected reveal mode.
- Daytime discussion timer with Host pause/resume/end-early controls.
- Private daytime voting with **Skip (Vote Nobody)** and configurable tie handling.
- Automatic win-condition checks after every night resolution and daytime elimination.
- End-of-game summary (winning team, roles, elimination order, night outcomes, voting results; no private killer signals) and **Play Again** with same group.
- Seamless reconnect/refresh recovery using room-scoped session tokens.

### Out-of-Scope (v1.0)
- Local Wi-Fi / offline LAN hosting inside a phone browser.
- Persistent SQL database, audit-log infrastructure, or cloud user profiles.
- Real-time free-text Killer chat, proposal mutexes, or nested confirmation timers.
- Dedicated non-playing Host operator dashboard.
- Optional camera-based anti-cheating.
- Multi-language UI (English only for v1.0).

### Future Versions (Post-MVP Roadmap)
- Optional **Table / Speaker-Only Display Mode** for groups with a spare iPad/laptop.
- Optional **Brief Verbal Defense Timer** between Round 1 tie and Runoff/Revote.
- Additional classic expansion roles (e.g., Vigilante, Jester, Bodyguard).
- Optional client-side `localStorage` match history across game nights.
- Multilingual voice packs and custom themed soundscapes.

---

## 06. Functional Requirements

Priorities: **P0** = Must-have for MVP launch, **P1** = High-value MVP polish, **P2** = Nice-to-have.

### 6.1 Room Management & Setup

| ID | Priority | Requirement |
|---|---|---|
| FR-001 | P0 | The Host can create a new game room and receive a unique short room code (4–6 uppercase alphanumeric characters, avoiding ambiguous chars like `0/O`, `1/I`). |
| FR-002 | P0 | The Host automatically joins the room as a normal playing participant (`isHost = true`, receives a secret role at game start). |
| FR-003 | P0 | Players join by entering the room code and a display name (no accounts, emails, or passwords). |
| FR-004 | P0 | Display names must be trimmed, sanitized, length-bounded (2–20 chars), and unique case-insensitively within the room. |
| FR-005 | P0 | Host can kick a player while in `LOBBY` (and mark/remove disconnected players cleanly during gameplay via Host Controls). |
| FR-006 | P0 | The game suggests default counts for Killers, Doctors, and Police based on current player count; the Host can override any count before starting. |
| FR-007 | P0 | Only non-host players mark themselves ready or undo it. The ready count excludes the host. Start game confirms host readiness and requires everyone connected and every other player ready. Start-game validation enforces `4 <= totalPlayers <= 20` (**U-05**), `killers >= 1`, `killers < (totalPlayers - killers)` (prevents instant Mafia win), and `killers + doctors + police <= totalPlayers`. |
| FR-008 | P0 | Host configures Game Mode (`Classic` default or `Masked`), Tie-Break Rule (`Runoff` default or `Full Revote`), Discussion Timer (default `180s`), Voting Timer (default `60s`), and Night Action Timer (default `30s`, `5s` wake buffer). |
| FR-009 | P1 | Host can share the room code or a deep link pre-filling the room code parameter (`?room=ABCD`) for convenience without leaking any role data. |

### 6.2 Role Assignment & Privacy

| ID | Priority | Requirement |
|---|---|---|
| FR-010 | P0 | Upon starting, the server randomly shuffles and assigns roles using a cryptographically adequate shuffle; `villagers = totalPlayers - (killers + doctors + police)`. |
| FR-011 | P0 | Each player receives **only** their own role and team over a private socket event. Killers also receive the list of fellow living Killers on their role reveal or Killer night screen. |
| FR-012 | P0 | Players must tap **"I've seen my role — Ready"** to acknowledge their role and dismiss the role card. Game transitions to `NIGHT_START` once all living players confirm (or Host forces start if a player stalls). |
| FR-013 | P0 | The Host's ordinary interface and `Host Controls` menu must never display secret role mappings, killer selections, doctor saves, police checks, or individual votes prior to voting close. |

### 6.3 Central Audio Announcement System

| ID | Priority | Requirement |
|---|---|---|
| FR-014 | P0 | Before starting the first night, the Host phone must run an interactive **Test Speaker Audio** gesture to unlock browser autoplay permissions and confirm Bluetooth speaker output. |
| FR-015 | P0 | All public game cues play centrally from the Host device only (no role-revealing audio or vibrations on individual player phones). |
| FR-016 | P0 | Fixed public announcements use pre-recorded `.mp3` clips (precached via Service Worker); dynamic eliminated player names use Web Speech API synthesis with automatic chime + on-screen headline fallback if TTS is unavailable (**U-02**). |
| FR-017 | P1 | Host can adjust volume, toggle subtle transition chimes, and toggle optional low-volume night ambience. |

### 6.4 Night Engine

| ID | Priority | Requirement |
|---|---|---|
| FR-018 | P0 | Every night executes phases in strict sequence: `NIGHT_START` → `KILLER_PHASE` → `DOCTOR_PHASE` → `POLICE_PHASE` → `NIGHT_RESOLUTION`. |
| FR-019 | P0 | **Dead roles are never skipped.** If all Doctors or all Police are eliminated, the server still plays their wake/sleep announcements and runs a **randomized decoy timer** around that role's rolling average duration (clamped within `wakeBufferSec + nightActionSec`, with jitter so dead turns never have an identical length). |
| FR-020 | P0 | Every role phase exposes a **nominal shared server deadline** (`phaseStartedAt + wakeBufferSec + nightActionSec`, `35s` by default) to sleeping/non-acting players. Internally, once all living actors of that role confirm, the server shortens only the internal timer (Killer/Doctor: `5s` wind-down; Police: `8s` read window) without broadcasting shortened `phaseEndsAt` values or room-wide snapshots to sleeping players. |
| FR-021 | P0 | During the `5s` buffer, living active-role players see a large **"Ready to Act"** button. Tapping it immediately opens their action UI; if they do not tap, their action UI auto-opens at `0s` of the buffer. Sleeping players always see the nominal full deadline and never receive mid-phase private action broadcasts. |
| FR-022 | P0 | **Killers:** All living Killers share a **Live Tap-Consensus Grid** showing living non-Killer players, real-time name tags of each Killer's current pick, and 4 optional 1-tap signal chips (`Police?`, `Doctor?`, `Dangerous`, `Trust me`). Tapping changes selection immediately; no free-text input exists. |
| FR-023 | P0 | If all living Killers select and confirm the same target before `0:00`, the target locks immediately and only living Killers transition to the `5s` post-confirm wind-down while sleeping players continue seeing the nominal phase deadline with zero network leaks. |
| FR-024 | P0 | If the Killer action timer reaches `0:00` without unanimity, the server selects the player with the **strict maximum number of taps**. If there is a tie for max taps or zero taps, **no kill occurs**. |
| FR-025 | P0 | **Doctors:** Every living Doctor independently selects one living player (self included; consecutive nights on the same player allowed) and confirms to lock. Once all living Doctors confirm, only living Doctors see the `5s` post-confirm wind-down. |
| FR-026 | P0 | **Police:** Every living Police independently selects one living non-self player and confirms. The server immediately returns the private result (`Killer` or `Not a Killer`), and once all living Police confirm, keeps an `8s` post-confirm read window (`min(remainingMs, 8s)`) before transitioning—without leaking the early finish to sleeping players. |
| FR-027 | P0 | **Simultaneous Dawn Resolution:** All submitted night actions resolve together after `POLICE_PHASE` completes. Any player selected by Killers is eliminated unless protected by at least one Doctor. |

### 6.5 Daytime, Voting, Win Check & Results

| ID | Priority | Requirement |
|---|---|---|
| FR-028 | P0 | At dawn, announce the public outcome (`"Last night, <Name> was eliminated."` or `"Nobody was eliminated last night."`) without revealing the victim's role. |
| FR-029 | P0 | Evaluate win conditions immediately after night resolution and again after every daytime elimination. |
| FR-030 | P0 | During `DISCUSSION`, all devices display the living player list and synchronized countdown timer. Host can **Pause**, **Resume**, or **End Discussion Early**. |
| FR-031 | P0 | During `VOTING`, every living player submits one locked private vote for any living non-self player OR **"Skip (Vote Nobody)"**. Votes remain secret until voting closes. |
| FR-032 | P0 | When all living players have voted or the timer expires, tally votes: if `Skip` is strictly highest or tied for highest, nobody is eliminated; if a single player is strictly highest, that player is eliminated; if 2+ players tie for highest, apply the pre-configured tie rule (**Runoff among tied players only** OR **Full Revote**). A second tie results in no elimination. |
| FR-033 | P0 | Newly voted-out players see the tally before entering spectator view. Eliminated players cannot act, vote or access secret role channels. Eliminated hosts default to Watch Game for phase controls. Watch Game follows public phases. All players see the same summary at game over. |
| FR-034 | P0 | Upon `GAME_OVER`, reveal the winning team, all players' roles, elimination order, night-by-night outcomes (including saves and investigations), and voting rounds. **Never** display Killer tap history or signal chips. |
| FR-035 | P1 | Provide a **"Play Again with Same Group"** action that returns all connected players to `LOBBY` preserving names and settings. |

### 6.6 Host Controls & Session Recovery

| ID | Priority | Requirement |
|---|---|---|
| FR-036 | P0 | Provide a compact `Host Controls` button accessible to the Playing Host for **Pause Game**, **Resume Game**, **Skip Current Phase** (paused/emergency), **Kick Disconnected Player**, **Restart to Lobby**, and **End Game**. |
| FR-037 | P0 | Any device refreshing or briefly disconnecting automatically reconnects using its stored room-scoped session token and resumes its exact role, alive state, and current screen without exposing other players' secrets. |

---

## 07. User Journeys & Workflows

### 7.1 Setup & Joining Journey
1. Host opens the app, taps **Create Room**, and confirms speaker audio via **Test Audio**.
2. Server generates a room code (e.g., `MK7P`) and puts Host into `LOBBY` as a participating player.
3. Host reads/shares `MK7P` aloud. Friends open the app on mobile data or Wi-Fi, tap **Join Room**, enter `MK7P` and their unique name.
4. Host verifies the player list, accepts or tweaks the suggested role counts, chooses Game Mode, Tie-Break Rule, and timers, and taps **Start Game**.

### 7.2 Role Assignment Journey
1. Server validates configuration, randomly assigns roles, and sends each player their private role card.
2. Players view their role privately (Killers also see fellow Killers' names), then tap **I've Seen My Role — Ready**.
3. Once all players confirm (or Host forces proceed), Host speaker plays *"Night has fallen. Everyone, close your eyes and go to sleep."*

### 7.3 Night Cycle Journey (Per Night)
1. **Killers Wake (`5s` + `30s`):**
   - Speaker: *"Killers, wake up."*
   - Living Killers see the `5s` **Ready to Act** gate (everyone else sees a dark neutral sleeping screen).
   - Shared `30s` clock runs: Killers use the Live Tap-Consensus Grid + optional 1-Tap Signal Chips.
   - Unanimous match locks immediately (screen turns calm until `0:00`); at `0:00`, max-tap player is chosen (tie / 0 taps = no kill).
   - Speaker: *"Killers, go back to sleep."*
2. **Doctors Wake (`5s` + `30s`):**
   - Speaker: *"Doctor, wake up."* (Played even if all Doctors are dead.)
   - Living Doctors tap **Ready** (or auto-open after `5s`), choose 1 living player (self & consecutive repeats allowed), and lock.
   - Speaker: *"Doctor, go back to sleep."*
3. **Police Wake (`5s` + `30s`):**
   - Speaker: *"Police, wake up."* (Played even if all Police are dead.)
   - Living Police tap **Ready** (or auto-open after `5s`), choose 1 living non-self player, and lock.
   - Private result (`Killer` / `Not a Killer`) displays immediately and remains on screen until `0:00`.
   - Speaker: *"Police, go back to sleep."*
4. **Dawn Resolution:**
   - Server resolves kill vs. Doctor save(s) and records Police check(s).
   - Speaker: *"Everyone, wake up."* + casualty announcement.
   - Win check runs; if game continues, enter `DISCUSSION`.

### 7.4 Day Discussion & Voting Journey
1. Living players discuss face-to-face while the shared countdown ticks (Host may Pause, Resume, or End Early).
2. Voting opens privately on all living players' phones with living non-self candidates + **Skip (Vote Nobody)**.
3. Votes lock upon submit; tally reveals when all living players vote or the timer hits `0:00`.
4. Ties trigger the pre-configured **Runoff** (only tied players selectable) or **Full Revote**. A second tie eliminates nobody.
5. Apply Game Mode reveal rule to eliminated player and evaluate win conditions.

### 7.5 Results & Replay Journey
1. Once either team wins, speaker announces victory and all screens display the `GAME_OVER` summary.
2. Host taps **Play Again** to return connected players to `LOBBY` for another round.

### 7.6 Server-Authoritative Game State Machine

```mermaid
stateDiagram-v2
    [*] --> LOBBY
    LOBBY --> ROLE_REVEAL : Host starts (valid config)
    ROLE_REVEAL --> NIGHT_START : All ready
    NIGHT_START --> KILLER_PHASE : Wake cue complete
    KILLER_PHASE --> DOCTOR_PHASE : Fixed 5s+30s ends
    DOCTOR_PHASE --> POLICE_PHASE : Fixed 5s+30s ends
    POLICE_PHASE --> NIGHT_RESOLUTION : Fixed 5s+30s ends
    NIGHT_RESOLUTION --> GAME_OVER : Win condition met
    NIGHT_RESOLUTION --> DAY_ANNOUNCEMENT : Game continues
    DAY_ANNOUNCEMENT --> DISCUSSION : Casualty announced
    DISCUSSION --> VOTING : Timer ends or Host ends early
    VOTING --> VOTE_RESOLUTION : All voted or timer ends
    VOTE_RESOLUTION --> VOTE_TIE_ROUND : First tie (Runoff or Revote)
    VOTE_TIE_ROUND --> VOTE_RESOLUTION : Tie round complete
    VOTE_RESOLUTION --> GAME_OVER : Win condition met
    VOTE_RESOLUTION --> NIGHT_START : No win yet
    GAME_OVER --> LOBBY : Play Again
```

---

## 08. Business Rules & Game Mechanics

### 8.1 Suggested Role Presets

All counts remain configurable by the Host before starting (minimum 4 players).

| Players | Killers | Doctors | Police | Villagers (Auto) |
|---:|---:|---:|---:|---:|
| 4 | 1 | 1 | 0 | 2 |
| 5 | 1 | 1 | 1 | 2 |
| 6 | 1 | 1 | 1 | 3 |
| 7 | 2 | 1 | 1 | 3 |
| 8 | 2 | 1 | 1 | 4 |
| 9 | 2 | 1 | 1 | 5 |
| 10 | 2 | 1 | 1 | 6 |
| 11 | 3 | 1 | 1 | 6 |
| 12 | 3 | 1 | 1 | 7 |

*Validation rules:* `players >= 4`; `killers >= 1`; `killers < (players - killers)`; `killers + doctors + police <= players`.

### 8.2 Game Modes (Reveal Rules)

Selected before start and locked for the entire game:
- **Classic (default)** reveals a Killer when the village votes them out. All other roles stay hidden until game over.
- **Masked** hides all roles on elimination until game over.

See the [review guide](docs/lobby-and-eliminations.md) for demo timers, spectator behavior and acceptance checks.

### 8.3 Killer Coordination Rules
- **No leadership:** No Captain, hierarchy, or rotation. All living Killers are equal.
- **Eligible targets:** Living non-Killer players only. Killers cannot target themselves, other Killers, or eliminated players.
- **Live Tap-Consensus Grid:** Each Killer has at most one active target selection at a time, visible immediately to all other living Killers as a name badge on that target card.
- **1-Tap Signal Chips:** Killers may optionally toggle one silent tag attached to their pick: `Police?`, `Doctor?`, `Dangerous`, `Trust me`. Tags are cleared after the phase ends and never persisted.
- **Early lock:** When all living Killers have tapped the **same** target, the choice locks immediately. Once all living Killers confirm, the phase ends after five seconds or at the original deadline, whichever comes first.
- **Timeout resolution (`0:00`):**
  - Strictly highest tap count → that target is selected for elimination.
  - Tie for highest tap count (e.g., `1 vs 1`) → **no kill**.
  - Zero taps → **no kill**.
- **Single surviving Killer:** Same UI; tapping one target locks immediately and waits out the remaining clock silently.

### 8.4 Doctor Rules
- May protect **any** living player, **including themselves**.
- **Consecutive protection allowed:** May protect the same player (e.g., a publicly revealed Police) on consecutive nights indefinitely.
- **Multiple Doctors:** All living Doctors wake simultaneously in the same `5s + 30s` window and act **independently**. If two Doctors protect different players, **both** players are protected that night; Doctors do not see each other's picks.
- Cannot protect eliminated players or change a selection once confirmed.
- No submission before `0:00` → that Doctor provides no protection.

### 8.5 Police Rules
- May investigate any living player **except themselves** or eliminated players.
- **Multiple Police:** All living Police wake simultaneously in the same `5s + 30s` window and act **independently**. Each receives only their own result.
- Result (`Killer` or `Not a Killer`) appears immediately upon locking and remains visible until the fixed `30s` timer ends.
- Cannot change a selection once confirmed.
- No submission before `0:00` → that Police's investigation is skipped.

### 8.6 Anti-Leak & Simultaneous Resolution Rules
- **Dead roles are never skipped:** Announcements still run identically when all Doctors or all Police are dead, using a randomized decoy duration around each role's per-room rolling average (clamped within `wakeBufferSec + nightActionSec`).
- **Simultaneous dawn resolution:** Killer elimination, Doctor protection(s), and Police investigation(s) are evaluated simultaneously at dawn. A Doctor targeted by Killers can therefore save themselves that same night; a Police targeted by Killers still receives their investigation result before dawn announces their death (unless saved).

### 8.7 Daytime Voting & Tie Rules
- Each living player gets `1` private vote per voting round.
- Cannot vote for self or eliminated players. Votes lock on confirmation.
- **Skip (Vote Nobody):** Always available in Round 1, Full Revote, and Runoff (**U-04**) so the city is never forced to eliminate.
- **Tie resolution (configured before start):**
  - **Runoff (default):** Round 2 restricts candidate choices to only the tied players (plus Skip). *Note:* Tied players who cannot vote for themselves may still vote for another tied player or Skip.
  - **Full Revote:** Round 2 re-opens voting with all living non-self candidates plus Skip.
- If **Skip** receives the strictly highest votes, ties for highest, or Round 2 ties again → **nobody is eliminated**.

### 8.8 Win Conditions

Evaluated immediately after every `NIGHT_RESOLUTION` and every `VOTE_RESOLUTION`:
- **City Victory:** `livingKillers === 0`
- **Mafia Victory:** `livingKillers >= livingNonKillers`

| Living Killers | Living Non-Killers | Result |
|---:|---:|---|
| 0 | 5 | City wins |
| 1 | 2 | Continue |
| 1 | 1 | Mafia wins |
| 2 | 3 | Continue |
| 2 | 2 | Mafia wins |
| 2 | 5 | Continue |

---

## 09. UI/UX Requirements

### 9.1 Screen Inventory

| Screen | Audience | Key Elements |
|---|---|---|
| **Landing** | All | Create Room, Join Room (room code + display name), dark cinematic title. |
| **Lobby & Config** | All (config controls for Host) | Room code banner, player list with connection dots, role counters with presets, Game Mode, Tie-Break Rule, Timers, Test Audio button, Start Game. |
| **Secret Role Card** | Individual Player | Role title, team badge, concise ability summary, fellow Killers list (Killers only), **"I've Seen My Role — Ready"** button. |
| **Night Sleeping Screen** | Inactive / Locked / Dead Players | Ultra-minimal low-brightness dark screen, neutral `"City is sleeping..."` text, no phase-specific colors or icons revealing active role. |
| **Wake Buffer (`5s` Gate)** | Active Living Role | Subtle dark card, countdown ring (`5 → 0`), large **"Ready to Act"** button (auto-advances at `0`). |
| **Killer Action Grid** | Living Killers | Shared `30 → 0` timer, living non-Killer cards showing live Killer pick badges + signal chips (`Police?`, `Doctor?`, `Dangerous`, `Trust me`), lock state message. |
| **Doctor Action** | Living Doctors | Shared `30 → 0` timer, all living players (including self badge), Confirm Save button, lock confirmation. |
| **Police Action & Result** | Living Police | Shared `30 → 0` timer, living non-self players, Confirm Investigate button, immediate high-contrast private result card (`Killer` / `Not a Killer`). |
| **Day Announcement & Discussion** | All | Dawn casualty headline (obeying reveal mode), living/eliminated roster, large shared discussion timer, Host Pause/End Early trigger. |
| **Private Voting** | Living Players | Candidate cards (excluding self), prominent **"Skip (Vote Nobody)"** option, Confirm Vote button, waiting state after submit. |
| **Game Over Summary** | All | Winning team banner, full role reveal table, elimination timeline, night saves/investigations, vote tallies, **Play Again** button. |
| **Host Controls Drawer** | Playing Host only | Compact gear icon opening Pause/Resume, Kick Player, Restart to Lobby, End Game (zero secret information). |

### 9.2 Visual & Interaction Principles
- **Theme:** Dark, minimal, cinematic, high-contrast party game aesthetic — **not** an admin dashboard.
- **Palette:** Near-black/charcoal canvas, muted crimson primary accent, warm gold secondary accent, muted emerald success, off-white primary text, cool grey secondary text.
- **Night privacy:** Low glare, neutral dark screens when inactive, zero role-colored flashes or notification banners, no audio/haptics on individual player phones during night phases.
- **Mobile-first ergonomics:** Minimum `48px` tap targets, one-thumb reachability, zero horizontal scroll, readable countdown typography from arm's length.
- **Typography:** Strong editorial serif/display headings paired with clean geometric sans-serif body text.

---

## 10. Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Performance & Latency** | Real-time state updates (including Killer taps and chips) propagate to all connected devices in `< 300ms` p95 on standard 4G/Wi-Fi. |
| **Synchronization** | Server is the single source of truth for phase transitions and countdown timestamps (`phaseEndsAt` UTC epoch ms); clients compute display timers using server-offset compensation. |
| **State Storage** | Active rooms reside strictly in **server RAM (in-memory store)** with automatic TTL cleanup (e.g., 2 hours after last activity). No SQLite or server-side audit log DB is required. |
| **Resilience** | Reconnecting clients recover full authorized state automatically via a room-scoped session token stored in `sessionStorage`/`localStorage`. |
| **Security & Privacy** | Every socket event validates session token, room membership, alive status, role permission, active phase, and target eligibility on the server. Never broadcast full role maps or private payloads and rely on frontend hiding. |
| **Input & Abuse Protection** | Strict message/name length caps, HTML/text sanitization, per-socket rate limiting, idempotent submission handling (duplicate taps rejected cleanly). |
| **Audio Reliability** | Must support both Web Audio/pre-recorded clips (`.mp3`/`.webm`) and Web Speech API fallback, tested via explicit user gesture prior to starting. |
| **Accessibility** | WCAG AA contrast for readable text, non-color indicators (labels/icons) for teams and vote states, clear focus/tap states. |

---

## 11. Error Handling & Edge Cases

| Edge Case | Deterministic System Behavior |
|---|---|
| **Staggered "Ready" taps during `5s` buffer** | Server runs one shared `5s` wake buffer → `30s` action clock. Tapping Ready unlocks the UI immediately; players who don't tap auto-open when `5s` finishes. Everyone ends at the exact same `0:00`. |
| **Player refreshes browser or loses signal briefly** | On reconnect, client presents its session token; server re-joins the socket to private channels and pushes the exact authorized snapshot for the current phase. |
| **Killer disconnects mid-night** | Remaining living Killers continue acting. Early-lock denominator stays all **living** Killers; phase waits for the `30s` timer and resolves cleanly at `0:00` by max taps, keeping the disconnected Killer's last tap counted (**U-01**). |
| **Killer tie or 0 taps at `0:00`** | No kill occurs that night (`"Nobody was eliminated last night."`). |
| **Doctor or Police disconnects / times out** | No protection / investigation is applied for that specific player; other living Doctors/Police still count. Phase still runs full `5s + 30s`. |
| **Host refreshes browser** | Host retains `isHost = true` via session token; reconnect restores Host Controls and re-prompts audio unlock if browser suspended playback. |
| **Host permanently disconnects / phone dies** | Server auto-pauses active timer after a `10s` grace window (`HOST_DISCONNECT_PAUSE_MS`) until the original Host reconnects (**U-03**). *(Host transfer is deferred to Post-MVP.)* |
| **Duplicate display name in lobby** | Rejected with clear inline validation error (`"That name is already taken in this room."`). |
| **Duplicate socket tab for same player** | Newer authenticated connection supersedes the older socket cleanly and disconnects the stale tab. |
| **Late or duplicate action / vote submission** | Server rejects any action received after `phaseEndsAt` or after lock confirmation without mutating state. |
| **Dead player attempts night action or vote** | Rejected server-side; client remains on spectator screen. |
| **All players vote Skip or fail to vote** | Nobody is eliminated; game proceeds to `NIGHT_START`. |
| **2-way tie in Runoff** | Tied players cannot vote for themselves (they may vote for the other tied player or Skip). A second tie results in no elimination. |
| **Audio playback blocked by OS** | UI displays a prominent one-tap **"Tap to Enable Audio"** banner on the Host phone without losing game state. |
| **Expired room code / token** | Client displays friendly error (`"Room not found or expired"`) and routes cleanly to Landing screen. |

---

## 12. Acceptance Criteria (MVP Complete)

The MVP is accepted when all criteria below pass on real mobile devices over mixed mobile data and Wi-Fi:

- [ ] Host creates a room with a short code and joins automatically as a playing participant.
- [ ] Multiple friends join via room code + unique name without creating accounts or connecting to the same Wi-Fi.
- [ ] Game suggests role counts by player count; Host can customize Killers, Doctors, Police, Game Mode, Tie-Break Rule, and timers.
- [ ] Start validation blocks `< 4` players, `0` Killers, `Killers >= Non-Killers`, and over-allocated special roles.
- [ ] Roles are randomly assigned server-side; no client receives another player's secret role or private action payload.
- [ ] Pre-game Speaker Audio Test unlocks audio on Host phone and plays announcements over a Bluetooth speaker.
- [ ] Dead Doctor and dead Police phases are **not** skipped and keep the exact same fixed `5s + 30s` timing.
- [ ] Killers see the Live Tap-Consensus Grid + 1-Tap Signal Chips (`Police?`, `Doctor?`, `Dangerous`, `Trust me`), lock early on unanimity, and resolve by strict max taps at `0:00` (tie / 0 taps = no kill).
- [ ] Multiple Doctors act independently and can protect themselves and the same player consecutively every night.
- [ ] Multiple Police act independently, cannot investigate themselves, and immediately see a private result readable for the remainder of the `30s` clock.
- [ ] Dawn resolves night actions simultaneously and hides eliminated roles in both Classic and Masked.
- [ ] Daytime voting includes **Skip (Vote Nobody)** and handles both configurable tie rules (Runoff vs. Full Revote); second tie eliminates nobody.
- [ ] Win conditions (City: `0` Killers; Mafia: `Killers >= Non-Killers`) trigger immediately after night and day resolutions.
- [ ] Browser refreshes by any player (including Host) recover seamlessly without leaking secrets.
- [ ] `GAME_OVER` displays complete role/outcome/vote history without exposing Killer tap/signal history.
- [ ] Groups can start multiple consecutive games cleanly via **Play Again**.

---

## 13. Dependencies & Constraints

- **Hosting:** Requires one lightweight HTTPS/WSS server hosting the Node.js WebSocket backend (and serving or paired with the static PWA frontend) so players on **mobile data and Wi-Fi** connect seamlessly with zero local LAN/firewall friction.
- **Browser APIs:** Requires modern iOS Safari / Android Chrome supporting WebSockets, Web Audio / HTMLAudioElement, and `localStorage`/`sessionStorage`.
- **Bluetooth Speaker:** Audio quality and latency depend on the Host phone staying paired and unmuted; OS autoplay policies require an initial user tap.
- **Screen Sleep:** Host phone (and optionally player phones) should request the Screen Wake Lock API where supported so the speaker device doesn't sleep mid-night.
- **Physical Environment:** Players sit together in one room and either close their eyes / place phones face-down or wear optional eye masks during sleep phases.

---

## 14. Risks & Open Questions

### Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **Host phone sleeps or disconnects Bluetooth mid-night** | Medium | High | Request Wake Lock API on Host screen; show audio status badge; provide one-tap audio resume & Pause in Host Controls. |
| **Mobile data drops briefly in indoor rooms** | Medium | Medium | Automatic Socket.IO reconnect with exponential backoff + session-token snapshot recovery; server remains authoritative. |
| **Screen glare / neighbor peeking in tight seating** | High | Medium | Ultra-dark neutral sleeping screen, low brightness guidance, optional physical eye masks, zero night animations/vibrations. |
| **Inconsistent browser Text-to-Speech voices** | High | Medium | Ship short pre-recorded announcement clips (`.mp3`) for all standard phrases; use Web Speech API only for dynamic player names or fallback. |
| **Server restart clears in-memory rooms** | Low | Medium | Keep deploys outside evening play windows; display graceful `"Session reset"` message if room disappears. |
| **Accidental wrong tap by Doctor/Police** | Medium | Low | Require explicit **"Confirm"** button after tapping a player card (single-tap select + confirm) so slips don't burn a turn. |

### Open Questions (For Post-MVP Consideration)
1. Should ties trigger an optional **30-second verbal defense timer** before Round 2 voting begins?
2. Should v1.1 include a **Table / Speaker-Only Mode** so groups with a spare iPad/laptop can offload the Bluetooth speaker from a player's phone?
3. Should completed game summaries optionally persist in browser `localStorage` for lifetime group stats?

---

## 15. Release Plan

| Milestone | Scope | Exit Deliverable |
|---|---|---|
| **M1 — Foundation & Lobby** | Project scaffold, dark design system, HTTPS/WSS server, room creation (Playing Host), room-code join, config presets & validation, secret role assignment & reveal cards. | Multiple phones join via mobile data/Wi-Fi and privately view roles. |
| **M2 — Night Engine & Audio** | Pre-game speaker audio test, announcement cues + clip fallbacks, shared `5s + 30s` clock, dead-role non-skipping, Killer Live Tap-Consensus Grid + Signal Chips, independent multi-Doctor/multi-Police, simultaneous dawn resolution. | Complete leak-proof automated night cycle with real phones. |
| **M3 — Day Engine & Full Loop** | Dawn reveal modes, discussion timer + Host Controls, private voting with Skip, Runoff/Full Revote tie handling, win-condition engine, Game Over summary, Play Again. | End-to-end playable Mafia session across multiple rounds. |
| **M4 — Hardening & Playtest** | Reconnect/refresh edge-case suite, Wake Lock, audio fallback stress tests, mobile Safari/Chrome layout polish, live 6–10 player room playtest. | Production-ready MVP v1.0. |
| **v1.1+ — Future Enhancements** | Optional Table/Speaker Display Mode, defense timer on ties, expansion roles, optional `localStorage` history. | Iterative expansion based on real playtest feedback. |

---

## 16. Appendix

### 16.1 Glossary
- **Playing Host:** The player who creates the room, configures rules, pairs their phone to the speaker, and still receives a normal secret role.
- **Wake Buffer (`5s`):** Shared short grace period after a role's wake announcement so players can uncover their eyes and tap **Ready to Act** before the `30s` clock starts.
- **Live Tap-Consensus Grid:** Shared silent targeting grid where living Killers see each other's current selections in real time without free-text chat.
- **1-Tap Signal Chip:** Optional predefined tactical tag (`Police?`, `Doctor?`, `Dangerous`, `Trust me`) attached to a Killer's target selection.
- **Night deadlines** apply equally in regular and demo rooms. When all living Killers or Doctors confirm, at most five seconds remain for that role. Empty roles still run their full window.
- **Simultaneous Dawn Resolution:** Evaluating Killer target, Doctor save(s), and Police investigation(s) together at the end of the night.

### 16.2 Recommended Technical Stack (For Architecture Phase)

| Layer | Choice |
|---|---|
| **Frontend** | React + TypeScript + Tailwind CSS (mobile-first PWA) |
| **Backend** | Node.js + Fastify or Express + Socket.IO (authoritative state machine) |
| **State Store** | In-memory JavaScript `Map` with TTL cleanup (zero DB overhead) |
| **Audio** | Pre-recorded audio clips (`.mp3`/`.webm`) + Web Speech API fallback |
| **Hosting** | Lightweight single-node HTTPS/WSS host supporting WebSockets (e.g., Render, Railway, Fly.io) |

### 16.3 Decision History (Draft v2.0 → PRD v1.0)

| Topic | Draft v2.0 | Finalized PRD v1.0 Decision | Rationale |
|---|---|---|---|
| **Connectivity** | Local Wi-Fi server hosted on Host device | Hosted HTTPS/WSS relay; works on mobile data & Wi-Fi | Mobile browsers cannot host Node servers; eliminates LAN/AP-isolation/HTTPS setup friction. |
| **Player Joining** | Both Host manual typing and QR self-join | Room-code self-join only | Removes duplicate registration paths and seat-claiming confusion. |
| **Host Role** | Dedicated non-playing Host Dashboard | **Playing Host** with compact `Host Controls` menu | Lets every friend play; automates the Godfather fully. |
| **Storage** | SQLite (8 tables) + admin audit logs | **In-memory** active room state + end-of-game recap | A 20-minute game is tiny (~5KB); removes unnecessary DB complexity. |
| **Night Timing** | Variable per-role timers (120s/30s/30s), early end | Shared fixed **`5s` Wake + `30s` Action** clock; **dead roles never skipped** | Eliminates timing leaks, dead-role leaks, and gives Police time to read results. |
| **Killer Coordination** | Real-time text chat + single proposal lock + nested 30s timer | **Live Tap-Consensus Grid + 1-Tap Signal Chips** (`30s` max; max-tap wins, tie = no kill) | Silent, fast, fits inside `30s`, eliminates race conditions and typing noise. |
| **Multi-Doctor / Multi-Police** | Ambiguous (config allowed >1, rules assumed 1) | Act **independently** inside the same `30s` window | Cleanly scales to any Host-chosen role count. |
| **Doctor Consecutive Save** | Unspecified | **Allowed** (including guarding revealed Police every night) | Matches group's preferred ruleset. |
| **Day Voting** | No Skip; Runoff only | **Skip (Vote Nobody)** included; Host picks **Runoff** or **Full Revote** | Prevents Day 1 forced kills and resolves deadlocks cleanly. |
