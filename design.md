# MAFIA — Design System & Motion Specification (`design.md`)

| Field | Value |
|---|---|
| **Visual World** | **Midnight Broadsheet & Parlor Deck** |
| **Document Version** | 1.0 (Approved from live interactive prototype in `demo/`) |
| **Last Updated** | 2026-12-28 |
| **Grounded In** | [PRD.md](./PRD.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [srs.md](./srs.md) · [WIREFRAMES.md](./WIREFRAMES.md) · [implementation.md](./implementation.md) |

---

## 1. Design Philosophy & Visual World

MAFIA looks like a **printed midnight broadsheet and a tactile parlor playing deck** — warm matte ink, newsprint bone typography, hairline editorial ledgers, and crisp physical interaction speed. It feels calm in a living room, legible from arm's length, and unmistakably human-crafted.

### Explicit Anti-Slop Bans (Never Re-Introduce)
- **No eyebrow kickers above headings** (e.g., never `"EYES ONLY"`, `"IN-PERSON DEDUCTION"`, `"PRIVATE FILE"`). Headings carry their own weight.
- **No spinning conic shimmer borders or colored drop-shadow glows** around buttons or cards.
- **No blurred ambient orbs (`blur-[90px]`), decorative glassmorphism, or `feTurbulence` noise grain.**
- **No floating icons inside tinted rounded squares/circles** (`h-14 w-14 rounded-2xl bg-crimson/15`).
- **No nested cards or puffy `rounded-2xl` wrappers around list rows.** Use full-width `1px` hairline-divided ledger rows (`border-b #282622`).
- **No circular donut timer spinners or rainbow confetti bursts.** Timers use oversized tabular numerals + a `2px` GPU-composited horizontal `TimeBar`.
- **No 3D cursor-tilt gimmicks, Unicode glyphs standing in for icons, or monospace used as a costume.**

---

## 2. Color Tokens & Contrast System

Warm matte ink & newsprint palette — zero bluish zinc, zero neon saturation.

```css
:root {
  /* Surfaces */
  --bg-sleep:    #090909; /* S04 SleepingScreen ONLY — minimum glare */
  --bg-canvas:   #111110; /* Primary app ground */
  --bg-surface:  #1a1917; /* Inputs, bottom sheets, face-down playing card */
  --bg-hover:    #22201d; /* Active / pressed row surface */
  --border-line: #282622; /* 1px solid hairline dividers */

  /* Ink & Hierarchy */
  --ink-primary:   #f2ede4; /* Warm newsprint bone (> 15:1 on #111110) */
  --ink-secondary: #a19b91; /* Warm stone (> 6.4:1 on #111110) */
  --ink-muted:     #6e6a62; /* Subtle metadata & disabled hints */

  /* Semantic Signals (never color-only — always pair with text or icon) */
  --signal-vermilion: #d43b2c; /* Killer / Eliminate / Danger / Final-15s */
  --signal-sage:      #3b8c5e; /* Doctor / City win / Speaker audio ready */
  --signal-ochre:     #c89b3c; /* Police / Tie warning / Offline / Skip */
}
```

### Browser Surface Theming
- `caret-color: #f2ede4`
- `::selection { background: rgba(212, 59, 44, 0.32); color: #f2ede4; }`
- `:focus-visible { outline: 2px solid #f2ede4; outline-offset: 2px; }`
- Minimal `4px` dark custom scrollbar (`#2f2c27`) on scrollable ledgers.

---

## 3. Typography Scale & Rules

| Role | Font Family | Size / Weight / Tracking | Allowed Usage |
|---|---|---|---|
| **Display / Masthead** | `Instrument Serif` | `34–68px` · `400` · `-0.02em` · line-height `0.90–1.0` | `Mafia` masthead, role titles, dawn/victory headlines, sheet titles |
| **UI & Body** | `Plus Jakarta Sans` | `14–16px` · `400–600` · `-0.01em` | Player rows, buttons, helper copy, inputs (`16px` prevents iOS Safari zoom) |
| **Tabular Numeric / Code** | `JetBrains Mono` (`tabular-nums`) | `11–68px` · `500–600` | **Strictly** countdown timers, ballot counts, row indexes, and the 5-char room code |

---

## 4. Spacing, Layout & Responsive Ergonomics

- **Baseline viewport:** `360px–430px` mobile portrait, `100dvh`, zero horizontal scroll, `env(safe-area-inset-bottom)` padding on sticky action bars.
- **Desktop framing:** Centered `390px` column on `#0c0c0b` studio ground.
- **Touch targets:** Every interactive control `>= 48×48px` (`min-h-[52px]` for primary CTAs, `min-h-[54px]` for selectable `PlayerCard` ledger rows).
- **Navigation chrome:** Phase-driven single-view router (no bottom tab bar or sidebar). Minimal top strip shows phase/count + `Copy link` + labeled `Host` pill (Host only). Single sticky primary CTA anchored in the bottom thumb zone.
- **Elevation rule:** Declare elevation once — `1px` solid hairline border (`#282622` / `#33302b`), never a border stacked under a wide soft shadow.

---

## 5. Live-Interaction Motion & Performance Specification

Every live real-time interaction (voting, Killer tap-consensus, Doctor/Police selection, Lobby roster joins/kicks) must feel **instantaneous, fluid, and GPU-smooth** under rapid multi-player updates.

### Easing & Duration Budget

```css
:root {
  --ease-out:    cubic-bezier(0.23, 1, 0.32, 1); /* Snappy UI enters & state swaps */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1); /* Native iOS-style bottom sheet */
}
```

| Interaction | Duration / Timing | Animated Properties | Rule |
|---|---|---|---|
| Button / row press (`:active`) | `140ms var(--ease-out)` | `transform: scale(0.97)` | Immediate tactile confirmation on every tap |
| Selection rail glide (`layoutId`) | `180ms var(--ease-out)` | `transform` | `2px` accent rail slides smoothly between `PlayerCard` rows |
| Teammate Killer pick badge (`layoutId`) | `180ms var(--ease-out)` | `transform` | `You` / teammate tags glide smoothly on live socket updates |
| CTA label / ballot counter swap | `140–160ms var(--ease-out)` | `transform: translateY(±5px)`, `opacity` | Rolling digit/label updates via `AnimatePresence mode="popLayout"` |
| Tab underline slide (`PillTabs`) | `200ms var(--ease-out)` | `transform` | Crisp `2px` bone underline sliding across `Join` / `Create` |
| Live ballot progress bar | `220ms var(--ease-out)` | `transform: scaleX(...)` | Smoothly fills as each secret ballot lands |
| `TimeBar` countdown | `1000ms linear` | `transform: scaleX(...)` | GPU-composited `origin-left` bar synced to server `phaseEndsAt` |
| Lobby roster enter / exit | `160ms var(--ease-out)` | `opacity`, `transform: translateY(-6px)` | Zero layout jank when friends join or are removed |
| Police verdict stamp settle | `220ms var(--ease-out)` | `transform: scale(1.2 → 1)`, `opacity` | Crisp editorial settle (never cartoonish wobble) |
| `HostControlsDrawer` bottom sheet | `300ms var(--ease-drawer)` | `transform: translateY(100% → 0)` | Interruptible springy sheet dismissal |
| Role Reveal hold curtain | **`320ms` open / `0ms` instant close** | `clip-path: inset(...)` | Asymmetric anti-peek timing: smooth reveal, zero-frame instant snap-mask on release |

### Live Responsiveness & Optimistic UI Rules
1. **Optimistic Killer taps (`night:killer_select`):** Move the `You` badge and `2px` selection rail **instantly** on pointer tap before waiting for server round-trip; reconcile cleanly if `RATE_LIMITED` or locked.
2. **Smooth multi-user convergence:** Use `AnimatePresence` + `layoutId` keyed by `playerId` (never array index) so concurrent socket events from teammates never teleport or flicker.
3. **Never animate from `scale(0)`:** Start entrances at `scale(0.82–0.96)` with `opacity: 0`.
4. **Animate compositor properties only:** `transform`, `opacity`, and `clip-path`. Never animate `width`, `height`, `top`, `left`, or `padding` on hot paths.
5. **Hover gating & reduced motion:** Wrap hover fills in `@media (hover: hover) and (pointer: fine)` and wrap the app root in `<MotionConfig reducedMotion="user">`.
6. **Hard Night Privacy Override (`SRS-CON-008`):** `S04 SleepingScreen` (`#090909`) MUST have **zero** animations, **zero** transitions, **zero** timers, **zero** haptics, and **zero** sounds—identical for all inactive, locked, and dead players.

---

## 6. Component Library Blueprint

| Component | Purpose | Key Visual & Motion Details |
|---|---|---|
| **`TactileButton`** | Single primary/secondary CTA | Variants: `bone`, `vermilion`, `sage`, `ochre`, `outline`. `min-h-[52px]`, `rounded-[12px]`, solid matte fill, `140ms` press scale, inline Lucide `Loader2` spinner when pending. |
| **`TimeBar`** | Universal phase timer bar | `2px` top edge track (`#282622`) with `origin-left` `scaleX` fill (`bone` / `vermilion` / `sage` / `ochre`). |
| **`PillTabs`** | 2-tab editorial switcher | Bottom `border-b #282622` with `layoutId` sliding `2px` `#f2ede4` underline (`200ms`). |
| **`RoomCodeInput`** | 5-cell room code field | Unambiguous uppercase alphabet filter, paste support, flat `#1a1917` `10px` cells, horizontal shake on invalid code (`280ms`). |
| **`PlayerCard`** | Hairline selectable row | `min-h-[54px]`, `border-b #282622`, crisp `5px` rounded square check indicator, optional `01..20` index, gliding `2px` left `layoutId` rail, `offline` Lucide icon+label badge. |
| **`WakeBufferGate`** | Shared `5s` role unlock gate | `TimeBar`, large `Instrument Serif` cue (`"Killers, wake up."`), oversized tabular `5→0` digit, bottom sticky `"Ready to act"` button. |
| **`HostControlsDrawer`** | Playing Host bottom sheet | Matte `#1a1917`, `--ease-drawer` slide, speaker volume slider + Test Sound, Pause/Resume, End Discussion, Force Advance, inline 2-tap Kick / Restart / End Game confirms. Zero secret data. |
| **`RecoveryOverlays`** | Global system state screens | Clean flat `#111110` editorial views for `HOST_OFFLINE_PAUSE` (`>10s`), `AUDIO_BLOCKED` top banner, `SUPERSEDED` tab, and `EXPIRED` room. |

---

## 7. Screen-by-Screen Visual & Motion Map

| ID | Screen | Ground / Accent | Signature Motion & Interactive States |
|---|---|---|---|
| **S01** | `LandingScreen` | `#111110` / Bone | Masthead fade-up, `layoutId` underline `Join`/`Create` tabs, 5-cell code input w/ error shake, solid bone CTA. |
| **S02** | `LobbyScreen` | `#111110` / Bone · Sage | Gold-free printed room code, `AnimatePresence` numbered player ledger w/ 2-tap Remove, collapsible `"Customize rules"`, `"Test speaker audio"` turning sage, vermilion `"Start game"`. |
| **S03** | `RoleRevealScreen` | `#111110` / Cream card `#f2ede4` | Double-framed playing card w/ **`clip-path` hold curtain** (`320ms` open, **`0ms` instant snap-close**), multi-touch guard, `"Hold, don't tap"` shake hint. |
| **S04** | `SleepingScreen` | `#090909` / Muted `#7a766e` | **Strictly zero motion, icons, lines, timers, or haptics.** Identical across all inactive/locked/dead views. |
| **S05** | `WakeBufferGate` | `#111110` / Ochre bar | `2px` bar + `5→0` tabular countdown + immediate local `"Ready to act"` unlock. |
| **S06** | `KillerNightScreen` | `#111110` / Vermilion | Gliding `killer-rail` + `layoutId` teammate tags, 4 crisp signal chips (`Police?`, `Doctor?`, `Dangerous`, `Trust me`), offline teammate badge (`U-01`), calm `#090909` locked screen. |
| **S07** | `DoctorNightScreen` | `#111110` / Sage | Gliding `doctor-rail`, self `"You"` tag, animated CTA label swap (`"Protect [Name]"`), calm `#090909` locked view. |
| **S08** | `PoliceNightScreen` | `#111110` / Ochre | Gliding `police-rail`, animated CTA swap (`"Investigate [Name]"`), stark broadsheet verdict w/ `220ms` `scale(1.2→1)` settle readable until `0:00`. |
| **S09** | `DayAnnouncementScreen` | `#111110` / Bone · Ochre | Newspaper rule framing massive headline (`"[Name] was eliminated."` / `"Nobody died last night."`), reveal badge per `GameMode`, `2px` `5s` bar. |
| **S10** | `DiscussionScreen` | `#111110` / Bone → Vermilion `<=15s` | Oversized `02:41` arm's-length timer + `2px` bar + clean 2-col hairline roster & struck-through eliminated list. |
| **S11** | `VotingScreen` | `#111110` / Vermilion · Ochre | Gliding `vote-rail`, dashed `"Skip — vote nobody"` (always enabled incl. `RUNOFF`, `U-04`), animated CTA swap, rolling live ballot counter + `scaleX` progress bar in waiting/spectator view. |
| **S12** | `GameOverScreen` | `#111110` / Winner ink | Clean typographic verdict (no confetti), hairline role ledger, left-clean match timeline (zero Killer taps/chips), solid bone `"Play again with same group"`. |

---

## 8. Handoff Notes for Phase 4 (`packages/client`)

When implementing **Phase 4 (`T4.1`–`T4.7`)** in [implementation.md](./implementation.md), migrate the approved components and CSS tokens directly from `demo/src/` into `packages/client/src/`:
1. Copy `demo/src/index.css` `@theme` tokens & utility classes into `packages/client/src/index.css`.
2. Reuse `TactileButton`, `TimeBar`, `PillTabs`, `RoomCodeInput`, `PlayerCard`, `WakeBufferGate`, `HostControlsDrawer`, and `RecoveryOverlays` directly, replacing demo callbacks with `emitAck()` / `useGameStore`.
3. Add `motion` (`^12.4`) to `packages/client/package.json` and wrap `main.tsx` in `<MotionConfig reducedMotion="user">`.
4. Ensure `demo/` remains untouched as a visual reference (or remove after Phase 4 passes live QA).
