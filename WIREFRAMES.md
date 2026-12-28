# MAFIA — UX Research, User Flows & Wireframes (`WIREFRAMES.md`)

| Field | Value |
|---|---|
| **Version** | 1.0 |
| **Target Viewport** | Mobile-first (`360px`–`430px` portrait, `100dvh`, safe-area inset aware) |
| **Grounded In** | [PRD.md](./PRD.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [architecture-essential.md](./architecture-essential.md) · [srs.md](./srs.md) · [implementation.md](./implementation.md) · [audit.md](./audit.md) |
| **Status** | Approved Design Blueprint — Zero Application Code Yet |

---

## 1. Document Discovery & Context Extraction

### 1.1 User Personas & Primary Goals

| Persona | Goal | Device Responsibility |
|---|---|---|
| **Playing Host** | Launch a match in `< 90s`, keep Bluetooth speaker cues clear, **play normally with a secret role**, and step in cleanly only when a friend disconnects or a break is needed. | Room creator; paired to Bluetooth/wired speaker; gets labeled `⚙ Host` menu with **zero** extra secret data. |
| **Killer (Mafia)** | Coordinate silently inside `30s` with fellow living Killers to agree on one target without typing noises or peeking leaks. | Live Tap-Consensus Grid + 4 silent 1-tap signal chips (`Police?`, `Doctor?`, `Dangerous`, `Trust me`). |
| **Doctor** | Save one living player each night (self-save & consecutive repeats allowed) with zero risk of fat-fingering the wrong name. | Single-tap select + explicit bottom sticky confirm (`Protect [Name]`). |
| **Police** | Investigate one living non-self player and calmly read `KILLER` / `NOT A KILLER` before the night clock ends. | Single-tap select + confirm (`Investigate [Name]`), result stays visible until `0:00`. |
| **Villager** | Stay unbothered at night (zero leaks), talk face-to-face during the day, and cast a secret ballot (including `Skip`). | Neutral dark sleeping screen at night; private daytime voting ballot. |
| **Eliminated Spectator** | Follow the game peacefully without accidentally leaking clues or submitting illegal actions. | Neutral sleeping screen at night; read-only roster & timer during the day. |

### 1.2 Core Features, Entities & Global States
- **Client-visible DTOs:** `ClientGameSnapshot` (projected allowlist), `KillerGridDTO` (living Killers only, wiped after `KILLER_PHASE`), `PoliceResultDTO` (acting Police only), `GameOverSummary` (zero Killer tap/chip history).
- **Global system states covered across screens:**
  - `Empty` (solo Host waiting in Lobby, 0 votes cast, 0 eliminated yet)
  - `Loading / In-Flight` (socket ack pending — button disabled with spinner)
  - `Active` (interactive role/voting view)
  - `Locked / Waiting` (action/vote confirmed, waiting silently for clock or remaining players)
  - `Paused` (Host manual pause **or** Host offline `>10s` auto-pause per `U-03`)
  - `Reconnecting` (subtle top pill while Socket.IO retries)
  - `Error` (inline field validation matching `ErrorCode` — never raw technical strings)
  - `Superseded Tab` (`session:superseded` when same player reconnects in another tab)
  - `Expired Room` (`ROOM_NOT_FOUND` after server restart or 2h idle TTL)

### 1.3 Cross-Document Conflict Check
All 7 prior cross-document discrepancies logged in [audit.md](./audit.md) are **already resolved**:
- Wire enums standardized to uppercase `POLICE_Q` / `DOCTOR_Q` / `DANGEROUS` / `TRUST_ME` (UI displays friendly labels).
- `host:end_game` standardized to `'HOST_ENDED'`; room cap error standardized to `'ROOM_FULL'` (`maxPlayers = 20`, `U-05`).
- Night actions accepted throughout `phaseStartedAt <= now <= phaseEndsAt` so tapping **Ready to Act** during the `5s` Wake Buffer never causes a spurious error.
- `U-01` (offline Killer stays in early-lock denominator), `U-02` (TTS eliminated name w/ chime + headline fallback), `U-03` (Host offline `>10s` auto-pause), `U-04` (`Skip` always enabled incl. Runoff), and `U-05` (20-player cap) are fully synced across all specs.

---

## 2. UX Research Synthesis & Actionable Design Rules

### 2.1 Research Findings (Tailored to In-Person Social Deduction)

1. **Multi-Device Companion Pattern (*Jackbox*, *Spyfall*, *Werewolf*):**
   - Zero accounts/passwords; open with a **5-character room code** or shareable `?room=CODE` deep link.
   - Use **large tappable player cards** (never dropdowns) for targets and votes to prevent fat-finger mistakes in dimly lit rooms.
   - End games with a scrollable **"receipt" timeline** (who was saved, checked, voted out) to fuel post-game banter, paired with a massive one-tap **"Play Again (Same Group)"** button that keeps everyone in the room.
2. **Secret Role Privacy (Hold-to-Reveal Best Practice):**
   - Never render a secret role statically or behind a click-toggle (too easy to expose by brushing the screen or handing a phone over).
   - Use a **press-and-hold card** with a visual fill ring; releasing the finger **instantly** snaps the mask back with zero fade-out animation (denies peeking frames to neighbors). If tapped quickly instead of held, shake subtly and show `"Hold to peek — don't tap"`.
3. **Critical MAFIA Anti-Leak Override:**
   - Standard party-game guides often recommend vibrating/chiming individual phones on phase transitions. **We explicitly reject that for MAFIA (`SRS-CON-008`).** In a quiet dark room, a single phone buzzing or flashing crimson reveals who the Killer/Doctor/Police is. **Only the Host's Bluetooth speaker** plays public audio; player phones remain completely silent, motionless, and low-glare during night phases.
4. **Cognitive Load & Progressive Disclosure (NN/g, Hick's Law):**
   - Keep **one clear job per screen** so every view passes the **5-second test** for first-time friends.
   - Hide secondary setup controls (custom timers, game mode, tie-break rule) inside a collapsed **"Customize Rules"** drawer in Lobby so 90% of groups just see: Code → Players → Preset → Test Audio → Start.
5. **Mobile Thumb-Zone Ergonomics (Hoober) & Dark Mode Elevation:**
   - Place the single primary CTA in the **bottom sticky thumb zone** (`>= 48×48px`). Place infrequent administrative triggers (`⚙ Host`) top-right with an explicit text label (no mystery-meat icon-only buttons).
   - Use near-black charcoal (`#0d0d0f`) with tonal surface elevation (`#17171c`, `#222229`) rather than pure `#000000` (reduces OLED smearing) and ultra-dark `#08080a` strictly for the night `SleepingScreen`.
   - Maintain **WCAG 2.1 AA** contrast (`>= 4.5:1` body text, `>= 3:1` UI borders/large text) and pair every color cue with an **icon or text label**.

### 2.2 Seven Enforceable UX Rules (`UX-01`–`UX-07`)

| ID | Rule | Concrete Standard |
|---|---|---|
| **UX-01** | **One Screen, One Primary Action** | Maximum **1 primary CTA** anchored in the bottom sticky thumb zone per view. |
| **UX-02** | **5-Second Clarity & Plain Copy** | Every screen leads with a plain-English heading answering *"What is happening?"* + *"What do I do?"*. Zero technical jargon (`phase`, `ack`, `socket`, `DTO`). |
| **UX-03** | **Progressive Disclosure** | Show smart defaults upfront (role preset, timers); tuck overrides behind a single expandable `"Customize Rules"` section and keep Host tools inside `⚙ Host`. |
| **UX-04** | **Forgiving, Mistake-Proof Actions** | High-stakes irreversible submits (Doctor save, Police check, Day vote, Kick/End/Restart) require **Tap → Confirm**; Killer picks remain freely switchable until lock/`0:00`. |
| **UX-05** | **Silent, Zero-Leak Night Privacy** | Neutral `#08080a` `SleepingScreen` identical across all inactive/locked/dead views. Zero player-phone audio, haptics, flashes, or role-colored glows at night. |
| **UX-06** | **No Mystery-Meat Icons** | Every navigation, utility, and status icon carries a clear text label (`⚙ Host`, `Copy Link`, `Skip`, `Hold to Peek`). |
| **UX-07** | **Ergonomic Dark Contrast** | Minimum `48×48px` tap targets, `360px` zero horizontal scroll, `100dvh` safe areas, tonal charcoal elevation, WCAG AA contrast, icon+text status coding. |

---

## 3. Information Architecture, Navigation & End-to-End User Flows

### 3.1 Global Navigation Structure
MAFIA intentionally has **no bottom tab bar and no hamburger sidebar**—the authoritative server state machine pushes players directly to their single relevant screen, eliminating navigation choices and accidental leaks.

```text
┌────────────────────────────────────┐
│ [Room MK7P]   [● Syncing] [⚙ Host] │  <- Minimal top bar (hidden on SleepingScreen)
├────────────────────────────────────┤
│       Active Phase Screen          │  <- Single phase-driven view (S01–S12)
├────────────────────────────────────┤
│  [   Primary Thumb-Zone CTA    ]   │  <- Sticky bottom action bar (safe-area padded)
└────────────────────────────────────┘
```
- **Top bar:** Shows only room code (Lobby/Day/GameOver), `ConnectionBadge` (**only** when reconnecting/offline), and labeled `⚙ Host` pill (Host only). Completely hidden on `S04 SleepingScreen`.
- **No back buttons inside gameplay:** Eliminates invalid client states.

### 3.2 Complete Screen & Overlay Inventory

| ID | Screen / Overlay | Component Path | Persona(s) | 1-Sentence Purpose |
|---|---|---|---|---|
| **S01** | **Landing** | `LandingScreen.tsx` | New User / Joiner | Lets players create a new room as Playing Host or join an existing room using a 5-character code and name. |
| **S02** | **Lobby & Setup** | `LobbyScreen.tsx` | Host & Joined Players | Displays the room code, live roster, suggested role preset, collapsible rule customization, mandatory speaker test, and Start button. |
| **S03** | **Secret Role Reveal** | `RoleRevealScreen.tsx` | All Living Players | Privately reveals each player's secret role (and fellow Killers) via a press-and-hold card before confirming readiness. |
| **S04** | **Night Sleeping** | `SleepingScreen.tsx` | Inactive / Locked / Dead | Displays an ultra-dark, identical, leak-proof waiting screen whenever a player has no active night task. |
| **S05** | **5s Wake Buffer Gate** | `WakeBufferGate.tsx` | Active Living Night Role | Gives freshly woken roles a `5s` countdown and big **Ready to Act** button before auto-opening the shared `30s` screen. |
| **S06** | **Killer Action Grid** | `KillerNightScreen.tsx` | Living Killers | Lets Killers silently coordinate one target via live tap markers and 4 one-tap signal chips inside the fixed `30s` clock. |
| **S07** | **Doctor Action** | `DoctorNightScreen.tsx` | Living Doctors | Lets each Doctor independently protect one living player (including themselves or repeat nights) with explicit confirmation. |
| **S08** | **Police Action & Result** | `PoliceNightScreen.tsx` | Living Police | Lets each Police investigate one non-self living player and read the private `Killer` / `Not a Killer` result until `0:00`. |
| **S09** | **Day Announcement** | `DayAnnouncementScreen.tsx` | All Players | Reveals who died last night (or that nobody died) obeying the chosen reveal mode before discussion starts. |
| **S10** | **Day Discussion** | `DiscussionScreen.tsx` | All Players | Displays the arm's-length countdown timer and living/eliminated roster during face-to-face room debate. |
| **S11** | **Private Voting** | `VotingScreen.tsx` | Living Players (Spectator for Dead) | Collects one secret locked ballot for an eligible player or **Skip (Vote Nobody)** across Round 1 and tie rounds. |
| **S12** | **Game Over Summary** | `GameOverScreen.tsx` | All Players | Reveals the winning team, all roles, night saves/checks, and vote history (never Killer taps/chips) with one-tap Replay. |
| **O01** | **Host Controls Sheet** | `HostControlsDrawer.tsx` | Playing Host Only | Compact bottom sheet for Pause/Resume, End Discussion, Force Advance, Kick, Restart, End Game, and audio controls—zero secrets. |
| **O02** | **Global System States** | `App.tsx` Overlays | Affected Player / All | Handles Paused / Host Offline `>10s`, Host `"Tap to Resume Audio"` banner, Duplicate Tab Superseded, and Expired Room recovery. |

### 3.3 End-to-End User Flows

#### Flow 1: Onboarding & Setup
```text
[S01 Landing]
  ├─ (Host: Tab "Create" -> Enter name -> Tap "Create Room") -> [S02 Lobby (Host View)]
  │    ├─ (Tap "Copy Invite Link" / Read 5-char code aloud)
  │    ├─ (Optional: Expand "Customize Rules" -> adjust roles/mode/tie/timers)
  │    ├─ (Tap "Test Speaker Audio" -> BT chime plays -> Unlocks audio)
  │    └─ (Valid config + >=4 players -> Tap "Start Game") -> [S03 Role Reveal]
  └─ (Friend: Open ?room=CODE or Tab "Join" -> Enter code + name -> Tap "Join Room")
       └─ [S02 Lobby (Player View)] -> (Wait for Host) -> [S03 Role Reveal]
```

#### Flow 2: Secret Role Reveal
```text
[S03 Role Reveal (Masked)]
  -> (Press & Hold card) -> [S03 Role Reveal (Exposed — instant snap-mask on release)]
  -> (Tap "I've Seen My Role — Ready") -> [S03 Waiting ("5 / 8 ready")]
  -> (All ready OR Host taps "Force Start" in O01)
  -> (Host speaker: "Night has fallen...") -> [S04 Sleeping Screen]
```

#### Flow 3: Leak-Proof Night Cycle (Repeated for Killers → Doctor → Police)
```text
[S04 Sleeping] -> (Speaker calls role: e.g. "Killers, wake up")
  ├─ (Inactive / Dead players) -> Stay on [S04 Sleeping] (identical, zero cues!)
  └─ (Active living role) -> [S05 Wake Buffer Gate (5s)]
       -> (Tap "Ready to Act" OR 5s expires)
       ├─ [S06 Killer Grid] -> (Tap target + optional chip) -> (All match OR 0:00) -> [S06 Locked Calm]
       ├─ [S07 Doctor]      -> (Tap player -> "Protect [Name]") -> [S07 Locked Calm]
       └─ [S08 Police]      -> (Tap non-self -> "Investigate [Name]") -> [S08 Private Result until 0:00]
  -> (Timer hits 0:00 -> Speaker: "[Role], go back to sleep") -> [S04 Sleeping]
  -> (After Police 0:00 -> Simultaneous Dawn Resolution -> Win Check)
       ├─ (Win met)   -> [S12 Game Over]
       └─ (Continues) -> [S09 Day Announcement (5s)] -> [S10 Discussion]
```

#### Flow 4: Day Discussion, Private Voting, Skip & Tie Handling
```text
[S10 Discussion] -> (Timer ends OR Host taps "Start Voting Now") -> [S11 Voting (Round 1)]
  -> (Tap candidate OR "Skip (Vote Nobody)" -> Tap "Lock Vote") -> [S11 Waiting ("6 / 8 voted")]
  -> (All voted OR 0:00 -> Server resolves votes)
       ├─ (Single top candidate, not Skip) -> Eliminate -> Reveal per GameMode -> Win Check
       │    ├─ (Win met)   -> [S12 Game Over] -> (Host taps "Play Again") -> [S02 Lobby]
       │    └─ (Continues) -> [S04 Sleeping (Next Night)]
       ├─ (Skip wins or ties top / 0 votes) -> No elimination -> [S04 Sleeping (Next Night)]
       └─ (2+ players tie in Round 1)       -> [S11 Voting (Round 2: RUNOFF or FULL_REVOTE, Skip ON)]
            -> (2nd tie = no elimination)   -> [S04 Sleeping (Next Night)]
```

#### Flow 5: Edge-Case & Recovery Flows
```text
Any Screen -> (Browser refresh / 4G drop) -> [Top "Reconnecting..." pill] -> (Token verified) -> Exact Active Screen
Any Screen -> (Same player opens 2nd tab) -> Old tab: [O02 "Opened in another tab"] | New tab: Active Screen
Any Active -> (Host offline >10s)       -> All: [O02 "Paused — waiting for Host"] -> Host returns -> Resume
Host View  -> (OS blocks audio)           -> [O02 "Tap to Resume Audio" banner] -> Tap -> Plays queued tone
Any Screen -> (Server restart / >2h TTL)  -> [O02 "Session expired"] -> (Tap "Back to Home") -> [S01 Landing]
```

---

## 4. Detailed Mobile-First Wireframes (`360px` Baseline)

### S01 — Landing (`LandingScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│                                    │
│              M A F I A             │
│    Automated Godfather for         │
│    face-to-face party play         │
│                                    │
│  ┌──────────────┬──────────────┐   │
│  │  Join Room   │ Create Room  │   │
│  └──────────────┴──────────────┘   │
│                                    │
│  Room Code                         │
│  ┌──────────────────────────────┐  │
│  │  M K 7 P                     │  │
│  └──────────────────────────────┘  │
│                                    │
│  Your Name                         │
│  ┌──────────────────────────────┐  │
│  │  Priya                       │  │
│  └──────────────────────────────┘  │
│  [!] That name is already taken.   │
│                                    │
│ ────────────────────────────────── │
│ ┌────────────────────────────────┐ │
│ │          Join Room             │ │
│ └────────────────────────────────┘ │
│  No account needed · Mobile/Wi-Fi  │
└────────────────────────────────────┘
```
*(When `"Create Room"` tab is selected, the Room Code input disappears cleanly, leaving only `"Your Name"` and bottom CTA `"Create Room"`.)*

#### 2. UX Rationale
- **`UX-01` / `UX-02`:** Immediately answers what the app is and gives one clear two-tab split with a single bottom thumb-zone button.
- **`UX-03`:** Deep links (`?room=MK7P`) auto-select **Join Room**, prefill the code, and focus `"Your Name"` immediately so friends join in 2 taps.
- **`UX-07`:** Large `52px` uppercase monospace code input (`autocapitalize="characters"`, `maxlength="5"`).

#### 3. Interactive States
- **Empty:** Join tab active by default; CTA disabled until valid 5-char code (Join) and 2–20 char name are entered.
- **Loading / In-Flight:** CTA shows `"Joining..."` / `"Creating..."` spinner; tabs/inputs locked to prevent duplicate room creates.
- **Error:** Inline alert directly below the offending input (`NAME_TAKEN`, `ROOM_NOT_FOUND`, `ROOM_FULL`, `GAME_ALREADY_STARTED`, `INVALID_PAYLOAD`).

#### 4. Exact Copy & Labels
- **Title / Subtitle:** `MAFIA` / `Automated Godfather for face-to-face party play`
- **Tabs:** `Join Room` · `Create Room`
- **Error copy:**
  - `NAME_TAKEN`: `"That name is already taken in this room."`
  - `ROOM_NOT_FOUND`: `"Room code not found or expired."`
  - `ROOM_FULL`: `"This room is full (20 players max)."`
  - `GAME_ALREADY_STARTED`: `"This game has already started."`

---

### S02 — Lobby & Setup (`LobbyScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│ ROOM: MK7P      [Copy Link] [⚙Host]│
├────────────────────────────────────┤
│ Players (6 / 20) · Need 4+         │
│ ┌────────────────────────────────┐ │
│ │ ● Aarav (Host, You)            │ │
│ │ ● Priya                 [Kick] │ │
│ │ ● Rahul                 [Kick] │ │
│ │ ● Neha                  [Kick] │ │
│ │ ● Kabir                 [Kick] │ │
│ │ ○ Sam (offline)         [Kick] │ │
│ └────────────────────────────────┘ │
│                                    │
│ Suggested Roles (6 players)        │
│ ┌────────────────────────────────┐ │
│ │ 1 Killer · 1 Doctor · 1 Police │ │
│ │ 3 Villagers (auto)             │ │
│ └────────────────────────────────┘ │
│ [▾ Customize Rules (Timers, Mode)] │
│   (Expanded inline when tapped:)   │
│   Killers   [-]  1  [+]            │
│   Doctors   [-]  1  [+]            │
│   Police    [-]  1  [+]            │
│   Reveal:   [Classic ▾]            │
│   On Tie:   [Runoff ▾]             │
│   Night: 30s | Day: 3m | Vote: 60s │
│                                    │
│ ┌────────────────────────────────┐ │
│ │ 🔊 Test Speaker Audio   [✓ OK] │ │
│ └────────────────────────────────┘ │
│ ────────────────────────────────── │
│ ┌────────────────────────────────┐ │
│ │          Start Game            │ │
│ └────────────────────────────────┘ │
└────────────────────────────────────┘
```
*(Player view omits `[Kick]`, `[Test Speaker Audio]`, `[Start Game]`, shows `"Rules set by Aarav"` read-only summary, and a calm `"Waiting for Host to start..."` footer.)*

#### 2. UX Rationale
- **`UX-03`:** Most groups never need custom timers, so **Customize Rules** starts collapsed—showing only Code, Roster, Suggested Preset, Test Audio, and Start (`5-second test`).
- **`UX-04`:** Speaker test sits right above **Start Game** with a green `[✓ OK]` badge so Host never forgets to unlock Bluetooth autoplay before Night 1.
- **`UX-06`:** Every icon has a label (`Copy Link`, `Kick`, `Test Speaker Audio`, `⚙ Host`).

#### 3. Interactive States
- **Empty (only Host joined):** Roster shows `Players (1 / 20)` + dashed helper row `"Share code MK7P so friends can join"`. Start CTA disabled (`"Need at least 4 players"`).
- **Invalid Config:** Inline crimson banner inside Rules area (`"Killers must be fewer than non-Killers"` / `"Too many special roles for 6 players"`). Start disabled.
- **Audio Not Tested (Host):** **Start Game** shows soft amber note `"Tap Test Speaker Audio first"` and requires confirmation tap (prevents silent Night 1).
- **Loading:** Start button displays `"Assigning roles..."` while server shuffles.

#### 4. Exact Copy & Labels
- **Header:** `ROOM: [CODE]` · `Copy Link` (changes to `Copied ✓` for 2s)
- **Reveal Modes:** `Classic (Hidden)` · `Full Role Reveal` · `Killer / Not Killer`
- **Tie Rules:** `Runoff (Tied Only)` · `Full Revote`
- **Audio Gate:** `Test Speaker Audio` → `Speaker Ready ✓`
- **CTA:** `Start Game` (Host) / `Waiting for Host to start...` (Players)

---

### S03 — Secret Role Reveal (`RoleRevealScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
  [State A: Masked]          [State B: While Holding]
┌────────────────────┐     ┌────────────────────────┐
│   Your Secret Role │     │    Your Secret Role    │
│                    │     │                        │
│  ┌──────────────┐  │     │  ┌──────────────────┐  │
│  │              │  │     │  │  ▲ MAFIA TEAM    │  │
│  │    SEALED    │  │     │  │                  │  │
│  │              │  │     │  │     KILLER       │  │
│  │   ( ◉ )      │  │     │  │                  │  │
│  │ Hold to peek │  │     │  │ Eliminate city   │  │
│  │              │  │     │  │ players quietly. │  │
│  └──────────────┘  │     │  │                  │  │
│                    │     │  │ Team: Rahul      │  │
│  Hide from nearby  │     │  └──────────────────┘  │
│  eyes before peek. │     │  Release to hide fast  │
│ ────────────────── │     │ ────────────────────── │
│ ┌────────────────┐ │     │ ┌────────────────────┐ │
│ │ I've Seen — Ok │ │     │ │   I've Seen — Ok   │ │
│ └────────────────┘ │     │ └────────────────────┘ │
└────────────────────┘     └────────────────────────┘
```

#### 2. UX Rationale
- **Web Research (Hold-to-Reveal):** Continuous press-and-hold eliminates accidental single-tap exposure. Releasing the thumb **instantly** snaps back to **SEALED** with zero fade-out transition (zero leaking frames).
- **`UX-05`:** Purely visual CSS hold ring—no sound or vibration that could alert neighbors.
- **`UX-01` / `UX-06`:** Bottom CTA stays disabled until the player completes at least one hold-reveal (prevents accidentally skipping their role without looking!).

#### 3. Interactive States
- **Quick Tap (Not Held):** Card shakes gently once with micro-hint `"Hold, don't tap — keep your finger down"`.
- **Multi-Touch Detected:** Instantly masks card if a second finger touches the screen.
- **Confirmed (`roleAcked`):** Transitions to calm waiting card: `"You're ready! Waiting for others (5 / 8 ready)"`.
- **Loading:** Button shows `"Saving..."` until `role:ack` ack returns.

#### 4. Exact Copy & Labels
- **Role blurbs (1 short line each):**
  - `KILLER`: `"Wake at night to silently pick a target with your team."` (+ `"Fellow Killer(s): [Names]"`)
  - `DOCTOR`: `"Wake at night to protect one living player (even yourself)."`
  - `POLICE`: `"Wake at night to check if one player is a Killer."`
  - `VILLAGER`: `"Talk, deduce, and vote out all Killers during the day."`
- **CTA:** `I've Seen My Role — Ready`

---

### S04 — Night Sleeping (`SleepingScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│                                    │
│                                    │
│                                    │
│                                    │
│            🌙  Shh...              │
│                                    │
│        City is sleeping.           │
│       Keep your eyes closed        │
│       and wait for the voice.      │
│                                    │
│                                    │
│                                    │
│                                    │
│                                    │
└────────────────────────────────────┘
```
*(Host phone still keeps a faint, minimal, ultra-low-opacity `[Host]` corner touch target only if paused/emergency is needed—no bright borders, no role cues, no timers.)*

#### 2. UX Rationale
- **`UX-05` (Zero-Leak Rule):** Rendered **identically** on `#08080a` (darkest canvas) for Villagers, non-active roles, dead spectators, and locked players across **all** night phases (`KILLER_PHASE`, `DOCTOR_PHASE`, `POLICE_PHASE`). Even a neighbor glancing across the table learns nothing.
- No countdown timer shown here, preventing players from reading remaining phase seconds to guess when Doctor or Police finishes.

#### 3. Interactive States
- **Normal Night:** Static low-brightness neutral screen (no animations, no haptics, no sounds).
- **Paused / Host Offline `>10s`:** Switches cleanly to `O02 Paused Overlay` so nobody sits blindfolded forever.
- **Reconnecting:** Zero bright flashing pills during night sleep; quietly retries in background.

#### 4. Exact Copy & Labels
- **Heading:** `City is sleeping.`
- **Subtext:** `Keep your eyes closed and wait for the voice.`

---

### S05 — 5s Wake Buffer Gate (`WakeBufferGate.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│                                    │
│          YOUR TURN                 │
│                                    │
│             ┌───┐                  │
│             │ 4 │  sec             │
│             └───┘                  │
│                                    │
│      Opening automatically...      │
│      Check nobody is peeking.      │
│                                    │
│                                    │
│ ────────────────────────────────── │
│ ┌────────────────────────────────┐ │
│ │         Ready to Act           │ │
│ └────────────────────────────────┘ │
└────────────────────────────────────┘
```

#### 2. UX Rationale
- **`UX-02` / `UX-05`:** Gives woken players time to uncover their eyes / adjust phones before the `30s` screen lights up with names. Uses dark neutral `#0d0d0f` with muted text (no bright role-colored flash).
- **`UX-01`:** Single thumb-zone **Ready to Act** button unlocks the UI locally with zero network round-trip; auto-opens at `0` synced to `wakeBufferEndsAt`.

#### 3. Interactive States
- **Countdown (`5→0`):** Updates locally via `clockOffsetMs`.
- **Tapped Early:** Immediately transitions to `S06`, `S07`, or `S08`; server accepts valid actions across `phaseStartedAt <= now <= phaseEndsAt`.
- **Untouched at `0`:** Automatically opens the active role screen at the shared `30s` clock mark.

#### 4. Exact Copy & Labels
- **Heading:** `Your Turn`
- **Helper:** `Opening automatically... Check nobody is peeking.`
- **CTA:** `Ready to Act`

---

### S06 — Killer Action Grid (`KillerNightScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│ KILLERS · Live Picks       ⏱ 0:22  │
├────────────────────────────────────┤
│ Tap the same name to lock early.   │
│ Ties or no taps = nobody dies.     │
│                                    │
│ ┌────────────────────────────────┐ │
│ │ Amit                           │ │
│ │  ▸ You [Police?]               │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │ Neha                           │ │
│ │  ▸ Rahul                       │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │ Kabir                          │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │ Riya                           │ │
│ └────────────────────────────────┘ │
│                                    │
│ Quick Signal (optional):           │
│ [Police?] [Doctor?]                │
│ [Dangerous] [Trust me]             │
│                                    │
│ ────────────────────────────────── │
│ Teammate: ○ Sam offline (U-01)     │
└────────────────────────────────────┘
```
*(When unanimous lock triggers OR after `0:00`, screen switches immediately to the calm Locked state below until `phaseEndsAt`:)*
```text
┌────────────────────────────────────┐
│ ✓ Target Locked: Neha      ⏱ 0:11  │
│                                    │
│ Close your eyes and wait quietly   │
│ for the speaker to end the turn.   │
└────────────────────────────────────┘
```

#### 2. UX Rationale
- **Eliminates text-chat bloat:** Fits effortlessly inside the `30s` shared timer with silent single taps instead of noisy keyboard typing.
- **`UX-04`:** Killers can switch taps freely until unanimity locks or `0:00` expires. Signal chips map clean UI labels (`Police?`, `Doctor?`, `Dangerous`, `Trust me`) to wire enums (`POLICE_Q`, `DOCTOR_Q`, `DANGEROUS`, `TRUST_ME`).
- **`UX-07`:** Offline badge (`○ Sam offline`) sets clear expectations under **U-01** (early lock waits for all living Killers; your tap still wins at `0:00` if highest).

#### 3. Interactive States
- **Empty (0 taps):** All cards show neutral unselected border; signal chips disabled until a target is picked.
- **Loading / Rate-Limited:** Rapid spam gently throttled (`RATE_LIMITED` shows `"Slow down a sec"` inline; never clears current pick).
- **Single Living Killer:** Tapping 1 name locks immediately and switches to calm Locked view while waiting silently to `0:00`.

#### 4. Exact Copy & Labels
- **Header:** `KILLERS · Live Picks`
- **Helper:** `Tap the same name to lock early. Ties or no taps = nobody dies.`
- **Chips:** `Police?` · `Doctor?` · `Dangerous` · `Trust me`
- **Locked View:** `Target Locked: [Name]` / `Close your eyes and wait quietly for the speaker to end the turn.`

---

### S07 — Doctor Action (`DoctorNightScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│ DOCTOR · Save One          ⏱ 0:24  │
├────────────────────────────────────┤
│ Who will you protect tonight?      │
│ You can save yourself or repeat.   │
│                                    │
│ ┌────────────────────────────────┐ │
│ │ ● Aarav (You)                  │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │ [✓] Neha            (selected) │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │   Amit                         │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │   Kabir                        │ │
│ └────────────────────────────────┘ │
│                                    │
│ ────────────────────────────────── │
│ ┌────────────────────────────────┐ │
│ │         Protect Neha           │ │
│ └────────────────────────────────┘ │
└────────────────────────────────────┘
```

#### 2. UX Rationale
- **`UX-04`:** Two-step **Tap card → Bottom sticky `"Protect [Name]"`** prevents a sleepy finger slip from burning the Doctor's locked save.
- **`UX-02`:** Explicitly reminds players `"You can save yourself or repeat."` (matching confirmed consecutive-save rule for revealed Police).
- Independent multi-Doctor privacy: never displays other Doctors' names or picks.

#### 3. Interactive States
- **Empty (none selected):** Bottom CTA disabled (`"Select a player"`).
- **Loading / In-Flight:** CTA shows `"Locking save..."`.
- **Locked / Confirmed:** Shows calm dark card: `"✓ Protecting Neha. Close your eyes and wait for the voice."` until `0:00`.
- **Error (`ALREADY_SUBMITTED` / `TIME_EXPIRED`):** Locks UI quietly without alarming popups.

#### 4. Exact Copy & Labels
- **Header:** `DOCTOR · Save One`
- **Prompt:** `Who will you protect tonight?`
- **Helper:** `You can save yourself or repeat a player.`
- **CTA:** `Protect [Name]` (disabled: `Select a player`)
- **Locked:** `Protecting [Name]. Close your eyes and wait for the voice.`

---

### S08 — Police Action & Result (`PoliceNightScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
  [State A: Pick Target]         [State B: Result (until 0:00)]
┌────────────────────────┐     ┌──────────────────────────────┐
│ POLICE · Check ⏱ 0:26  │     │ POLICE · Result     ⏱ 0:18   │
├────────────────────────┤     ├──────────────────────────────┤
│ Who do you suspect?    │     │                              │
│                        │     │   ┌──────────────────────┐   │
│ ┌────────────────────┐ │     │   │      [!] KILLER      │   │
│ │ [✓] Rahul          │ │     │   │                      │   │
│ └────────────────────┘ │     │   │   Rahul is a KILLER  │   │
│ ┌────────────────────┐ │     │   └──────────────────────┘   │
│ │   Neha             │ │     │                              │
│ └────────────────────┘ │     │   (OR emerald calm card:)    │
│ ┌────────────────────┐ │     │   ┌──────────────────────┐   │
│ │   Amit             │ │     │   │  ✓  NOT A KILLER     │   │
│ └────────────────────┘ │     │   │ Neha is NOT a Killer │   │
│  (Yourself hidden)     │     │   └──────────────────────┘   │
│ ────────────────────── │     │                              │
│ ┌────────────────────┐ │     │  Close your eyes when ready. │
│ │ Investigate Rahul  │ │     │  Result stays visible here.  │
│ └────────────────────┘ │     └──────────────────────────────┘
└────────────────────────┘
```

#### 2. UX Rationale
- **Fixes original PRD bug:** Fixed `30s` clock lets the Police confirm at `0:24` and calmly read the private result for `24` seconds—no rushed `"go back to sleep"` before reading!
- **`UX-04` / `UX-07`:** Two-step **Tap → `"Investigate [Name]"`** prevents mistakes; high-contrast badge pairs **icon + text** (`[!] KILLER` crimson vs. `✓ NOT A KILLER` emerald) so colorblind players read it instantly.

#### 3. Interactive States
- **Empty (none selected):** Bottom CTA disabled (`"Select a player"`).
- **Loading:** CTA displays `"Checking..."` while awaiting private `police:result`.
- **Error:** Self-selection structurally impossible (omitted from list); dead players hidden.

#### 4. Exact Copy & Labels
- **Header:** `POLICE · Check` → `POLICE · Result`
- **Prompt:** `Who do you suspect?`
- **CTA:** `Investigate [Name]`
- **Results:** `[!] [Name] is a KILLER` / `✓ [Name] is NOT a Killer`

---

### S09 — Day Announcement (`DayAnnouncementScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│ ☀ DAWN · NIGHT 1           [⚙Host] │
├────────────────────────────────────┤
│                                    │
│                                    │
│         Last night,                │
│         NEHA was eliminated.       │
│                                    │
│  ┌──────────────────────────────┐  │
│  │  Role: Hidden (Classic)      │  │
│  └──────────────────────────────┘  │
│  (Role Reveal: "Role: Doctor")     │
│  (Killer Reveal: "NOT a Killer")   │
│                                    │
│                                    │
│  Discussion starts in 4s...        │
│                                    │
└────────────────────────────────────┘
```
*(No-kill dawn headline: `"Nobody was eliminated last night."`)*

#### 2. UX Rationale
- **`UX-02`:** Giant readable headline mirrors the Host speaker announcement (`U-02` fallback ensures players can always read the name even if TTS fails on a phone).
- Brief `5s` dramatic beat creates table energy before opening the `3:00` discussion clock.

#### 3. Interactive States
- **Saved / Tied Night:** `"Nobody was eliminated last night."` with emerald `✓ Safe Night` badge.
- **Host Force Advance:** Host can skip ahead from `O01 HostControlsDrawer` if needed.

#### 4. Exact Copy & Labels
- **Headlines:** `Last night, [Name] was eliminated.` / `Nobody was eliminated last night.`
- **Reveal badges:** `Role hidden (Classic)` · `Was: [Role]` · `Was: KILLER` / `Was: NOT a Killer`

---

### S10 — Day Discussion (`DiscussionScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│ ☀ DAY 1 · DISCUSS          [⚙Host] │
├────────────────────────────────────┤
│                                    │
│             ┌────────┐             │
│             │  2:41  │             │
│             └────────┘             │
│        Talk face-to-face!          │
│                                    │
│  Alive (5)                         │
│  ● Aarav (You)   ● Priya           │
│  ● Rahul         ● Kabir           │
│  ● Sam                             │
│                                    │
│  Eliminated (1)                    │
│  ✕ Neha          (Hidden)          │
│                                    │
│ ────────────────────────────────── │
│ ┌────────────────────────────────┐ │
│ │     End Discussion & Vote      │ │  <- Host only
│ └────────────────────────────────┘ │
└────────────────────────────────────┘
```

#### 2. UX Rationale
- **`UX-02`:** Giant central timer readable from arm's length across a living room table—players should look at **each other**, not at their phones.
- **`UX-01`:** Single convenient Host button (`End Discussion & Vote`) right in the thumb zone so groups don't sit waiting if everyone already agrees on a vote. Non-Host players see `"Voting opens when the timer ends."`

#### 3. Interactive States
- **Final 15s:** Timer subtly shifts to warm gold accent (visual cue to wrap up debate).
- **Paused:** Dimmed clock + `O02 Paused` overlay (`Resume` button for Host).

#### 4. Exact Copy & Labels
- **Header:** `DAY [N] · DISCUSS`
- **Helper:** `Talk face-to-face! Put phones down.`
- **Host CTA:** `End Discussion & Vote`

---

### S11 — Private Voting (`VotingScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│ 🗳 VOTE · Round 1          ⏱ 0:48  │
├────────────────────────────────────┤
│ Who should the city eliminate?     │
│ Secret until voting closes.        │
│                                    │
│ ┌────────────────────────────────┐ │
│ │ [✓] Rahul                      │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │   Priya                        │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │   Kabir                        │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │   Sam                          │ │
│ └────────────────────────────────┘ │
│                                    │
│ ┌────────────────────────────────┐ │
│ │ ⊘ Skip (Vote Nobody)           │ │  <- Always visible (U-04)
│ └────────────────────────────────┘ │
│                                    │
│ ────────────────────────────────── │
│ ┌────────────────────────────────┐ │
│ │       Lock Vote: Rahul         │ │
│ └────────────────────────────────┘ │
└────────────────────────────────────┘
```

#### 2. UX Rationale
- **`UX-04`:** Two-step **Tap → `"Lock Vote: [Name | Skip]"`** prevents accidental elimination votes.
- **Confirmed `U-04`:** **`Skip (Vote Nobody)`** is separated slightly below player cards with an explicit icon + label so nobody mistakes it for a player name, and stays enabled in Round 1, Full Revote, **and** Runoff.
- **Tie clarity:** Round 2 adds a gold banner: `"Tie! Runoff — tied players only"` or `"Tie! Full Revote"`.

#### 3. Interactive States
- **Waiting (After Submit):** Switches to calm receipt: `"✓ Vote locked (5 / 6 voted). Waiting for voting to close..."` (shows counts only—never *who* voted for *whom*).
- **Eliminated Spectator:** Shows read-only banner `"You are eliminated — watching vote (5 / 6 voted)"`.
- **Loading / Error:** Button disabled while ack pending; `ALREADY_SUBMITTED` / `TIME_EXPIRED` lock cleanly.

#### 4. Exact Copy & Labels
- **Header:** `VOTE · Round 1` · `RUNOFF · Round 2` · `REVOTE · Round 2`
- **Skip Card:** `Skip (Vote Nobody)`
- **CTA:** `Lock Vote: [Name]` / `Lock Vote: Skip` (disabled: `Select a choice`)

---

### S12 — Game Over Summary (`GameOverScreen.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│ GAME OVER                  [⚙Host] │
├────────────────────────────────────┤
│ ┌────────────────────────────────┐ │
│ │      CITY WINS!  (emerald)     │ │
│ │   (or MAFIA WINS! crimson)     │ │
│ │   (or ENDED BY HOST gold)      │ │
│ │   Duration: 14m · 3 Nights     │ │
│ └────────────────────────────────┘ │
│                                    │
│ All Roles                          │
│  Aarav   Villager   ● Alive        │
│  Priya   Doctor     ● Alive        │
│  Rahul   Killer     ✕ Night 2      │
│  Neha    Police     ✕ Night 1      │
│  Kabir   Villager   ✕ Day 1        │
│  Sam     Killer     ✕ Day 2        │
│                                    │
│ Night & Vote Timeline              │
│  N1: Target Neha · Saved: Priya    │
│      Police check: Rahul = KILLER  │
│  D1: Kabir voted out (3–2–1)       │
│  (Scrollable — NO Killer taps!)    │
│                                    │
│ ────────────────────────────────── │
│ ┌────────────────────────────────┐ │
│ │   Play Again (Same Group)      │ │  <- Host only
│ └────────────────────────────────┘ │
└────────────────────────────────────┘
```

#### 2. UX Rationale
- **Web Research (Post-Game Receipt):** Feeds the loud post-game debate (*"I saved Priya Night 1!"*) while strictly enforcing `SRS-FR-032` (**never** displays Killer live taps or signal chips).
- **`UX-01`:** Massive bottom sticky **"Play Again (Same Group)"** keeps everyone in the same room code for instant rematches.

#### 3. Interactive States
- **Non-Host Player:** Sees identical summary with footer `"Waiting for Host to start next round..."`.
- **Host Ended Early:** Shows gold `"Game Ended by Host"` banner with complete role reveal.

#### 4. Exact Copy & Labels
- **Banners:** `CITY WINS!` · `MAFIA WINS!` · `GAME ENDED BY HOST`
- **CTA:** `Play Again (Same Group)`

---

### O01 — Host Controls Bottom Sheet (`HostControlsDrawer.tsx`)

#### 1. ASCII Layout & Hierarchy
```text
┌────────────────────────────────────┐
│ ⚙ Host Controls              [✕]   │
├────────────────────────────────────┤
│ Speaker Audio                      │
│ [━━━━━━━━●━━] 80%    [Test Audio]  │
│                                    │
│ Game Controls                      │
│ ┌────────────────────────────────┐ │
│ │ ⏸ Pause Game                   │ │  <- toggles to "▶ Resume Game"
│ │ ⏭ End Discussion & Vote        │ │  <- shown in DISCUSSION only
│ │ ⏭ Force Advance Phase          │ │  <- ROLE_REVEAL / DAWN / paused
│ └────────────────────────────────┘ │
│                                    │
│ Players (Tap twice to kick)        │
│  Priya (●)                 [Kick]  │
│  Sam   (○ offline)         [Kick]  │
│                                    │
│ Danger Zone                        │
│ [Restart to Lobby]    [End Game]   │
│                                    │
│  No secret roles or votes shown.   │
└────────────────────────────────────┘
```

#### 2. UX Rationale
- **`UX-03` / `UX-06`:** Accessible via labeled `⚙ Host` top-right pill during any active phase without cluttering the Playing Host's normal view.
- **`UX-04`:** Destructive buttons (**Kick**, **Restart to Lobby**, **End Game**) switch inline to `"Confirm Kick?"` / `"Confirm End?"`—zero stacked modal popups.
- **Privacy Guarantee:** Explicit footer note reassures friends that the Playing Host has zero cheat buttons or secret views.

#### 3. Interactive States
- **Paused State:** Primary row highlights **`▶ Resume Game`** in emerald.
- **Inline Confirm:** Clicking `[End Game]` changes button to crimson `[Tap Again to End]` for `4s` before resetting.

---

### O02 — Global Recovery & System States (`App.tsx` Overlays)

```text
[1. Host Offline >10s Auto-Pause]     [2. Host Audio Blocked Banner]
┌────────────────────────────────┐    ┌────────────────────────────────┐
│   ⏸ Game Paused                │    │ ⚠ Speaker audio was paused.    │
│   Waiting for Aarav (Host)     │    │ [   Tap to Resume Audio    ]   │
│   to reconnect...              │    └────────────────────────────────┘
└────────────────────────────────┘

[3. Duplicate Tab Superseded]         [4. Expired Room / Restart]
┌────────────────────────────────┐    ┌────────────────────────────────┐
│   Opened in another tab        │    │   Session expired              │
│   Continue playing in your     │    │   This room closed or expired. │
│   newest browser tab.          │    │ [      Back to Home        ]   │
└────────────────────────────────┘    └────────────────────────────────┘
```
- **UX Rationale:** Clear, blame-free recovery copy (`UX-02`) with exactly **1** obvious recovery action (`UX-01`) and zero raw error codes shown to players.

---

## 5. Visual System & Accessibility Specification

### 5.1 Dark Editorial Palette & Contrast Targets

| Token | Hex | Role | Contrast Notes |
|---|---|---|---|
| `--bg-sleep` | `#08080a` | `SleepingScreen` only | Minimal glare in dark room |
| `--bg-canvas` | `#0d0d0f` | Primary app background | Avoids pure `#000` OLED smearing |
| `--bg-surface` | `#17171c` | Cards & bottom sheets | Tonal elevation layer 1 |
| `--bg-elevated` | `#222229` | Selected cards & chips | Tonal elevation layer 2 |
| `--accent-crimson` | `#b83232` | Mafia / Killer / danger CTA | Desaturated red; off-white text (`> 5:1`) |
| `--accent-gold` | `#c9a24b` | Warnings / ties / final-15s timer | Used with dark text or as border/label |
| `--accent-emerald` | `#2f7d57` | City win / Doctor / Safe / Ready | Desaturated green; paired w/ `✓` icon |
| `--text-primary` | `#f2efe9` | Headings & primary copy | `~17:1` against `#0d0d0f` (WCAG AAA) |
| `--text-secondary` | `#9ca0ab` | Helper text & timestamps | `~7.1:1` against `#0d0d0f` (WCAG AA+) |

### 5.2 Typography, Ergonomics & 5-Second Audit Checklist
- **Typography:** Editorial serif display font (e.g., *Fraunces* / *Playfair Display* fallback serif) for `MAFIA`, Role titles, and Dawn/Victory headlines; clean sans-serif (*Inter* / system UI) for cards, buttons, and helper text; tabular monospace numerals (`font-variant-numeric: tabular-nums`) on all timers so digits never jitter.
- **Sizing:** Minimum `48×48px` tap targets, `16px` body/inputs (prevents iOS Safari auto-zoom on focus), `>= 44px` display timers, `env(safe-area-inset-bottom)` padding on sticky bottom bars.
- **5-Second Test Pass (Every Screen):**
  - Can a first-time player tell **what phase it is** in 1 second? (Yes — plain header.)
  - Can they tell **their single next action** in 3 seconds? (Yes — 1 sticky bottom CTA.)
  - Can any neighbor cheat by watching the screen? (No — Hold-to-Reveal + identical `#08080a` `SleepingScreen` + zero sounds/haptics on player phones.)
