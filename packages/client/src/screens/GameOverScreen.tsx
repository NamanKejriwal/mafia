import { useRef, useState, type CSSProperties } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, ArrowLeft, Settings2, Square } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot, type Role } from '@mafia/shared';
import { getNextRovingIndex } from '../components/a11y.js';
import { Button } from '../components/Button.js';
import { prefersReducedMotion, shouldPlayMotionOnce } from '../components/motion.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface GameOverScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onLeaveRoom: () => Promise<void>;
}

type EndMode =
  | 'CITY_WIN'
  | 'CITY_LOSE'
  | 'MAFIA_WIN'
  | 'MAFIA_LOSE'
  | 'JESTER_WIN'
  | 'JESTER_LOSE'
  | 'HOST_ENDED';

function formatDuration(durationSec: number): string {
  const safe = Math.max(0, Math.floor(durationSec));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}

// Consistent role palette across Lobby, RoleCardStage, Night, and GameOver
const ROLE_STYLES: Record<Role, { label: string; avatar: string; text: string }> = {
  KILLER: {
    label: 'Killer',
    avatar: 'border-danger-border bg-danger-surface text-danger-ink',
    text: 'text-danger-ink',
  },
  DOCTOR: {
    label: 'Doctor',
    avatar: 'border-success-border bg-success-surface text-success-ink',
    text: 'text-success-ink',
  },
  POLICE: {
    label: 'Police',
    avatar: 'border-ochre-border bg-ochre-surface text-ochre',
    text: 'text-ochre',
  },
  VILLAGER: {
    label: 'Villager',
    avatar: 'border-hairline bg-canvas text-stone',
    text: 'text-stone',
  },
  JESTER: {
    label: 'Jester',
    avatar: 'border-jester-border bg-jester-surface text-jester-ink',
    text: 'text-jester-ink',
  },
};

// Finite GPU-only burst (18 pieces, stops cleanly at ~900ms, zero infinite loop, zero shadowBlur)
const WIN_BURST_PIECES = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2;
  const dist = i % 3 === 0 ? 104 : i % 2 === 0 ? 78 : 56;
  return {
    dx: `${Math.round(Math.cos(angle) * dist)}px`,
    dy: `${Math.round(Math.sin(angle) * dist * 0.72)}px`,
    rot: `${(i % 2 === 0 ? 1 : -1) * (90 + (i % 4) * 35)}deg`,
    delay: `${(i % 4) * 30}ms`,
  };
});

export function GameOverScreen({ snapshot, onOpenHostMenu, onLeaveRoom }: GameOverScreenProps) {
  const { roomCode, phaseVersion, me, gameOver } = snapshot;
  const scopeRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const castAnimatedRef = useRef(false);
  const [activeTab, setActiveTab] = useState<'cast' | 'timeline'>('cast');
  const [restarting, setRestarting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const winner = gameOver?.winner ?? 'HOST_ENDED';
  const mode: EndMode =
    winner === 'HOST_ENDED'
      ? 'HOST_ENDED'
      : winner === 'JESTER'
        ? me.team === 'JESTER'
          ? 'JESTER_WIN'
          : 'JESTER_LOSE'
        : winner === 'CITY'
          ? me.team === 'CITY'
            ? 'CITY_WIN'
            : 'CITY_LOSE'
          : me.team === 'MAFIA'
            ? 'MAFIA_WIN'
            : 'MAFIA_LOSE';

  // Dedicated 5-mode Peak-End choreography (<=1050ms, GPU-only, deduplicated, zero tab re-stagger)
  useGSAP(
    () => {
      if (!gameOver || prefersReducedMotion()) return;
      const key = `gameover:${roomCode}:${phaseVersion}:${mode}`;
      if (!shouldPlayMotionOnce(key)) return;

      const tl = gsap.timeline();
      tl.fromTo(
        '.go-chrome',
        { opacity: 0.5 },
        { opacity: 1, duration: 0.42, ease: 'power2.out' },
        0.18,
      );

      if (mode === 'CITY_WIN') {
        const strokes = scopeRef.current?.querySelectorAll<SVGGeometryElement>('.go-stroke') ?? [];
        strokes.forEach((s) => {
          const len = s.getTotalLength();
          gsap.set(s, { strokeDasharray: len, strokeDashoffset: len });
        });
        tl.fromTo(
          '.go-crest',
          { scale: 0.55, rotation: -8, opacity: 0 },
          { scale: 1, rotation: 0, opacity: 1, duration: 0.42, ease: 'back.out(2)' },
          0,
        )
          .to(strokes, { strokeDashoffset: 0, duration: 0.52, stagger: 0.08, ease: 'power2.out' }, 0.08)
          .fromTo(
            '.go-wave',
            { scale: 0.55, opacity: 0.78 },
            { scale: 2.35, opacity: 0, duration: 0.68, stagger: 0.1, ease: 'power2.out' },
            0.08,
          )
          .fromTo(
            '.go-outcome',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, ease: 'power2.out' },
            0.18,
          )
          .fromTo(
            '.go-title',
            { clipPath: 'inset(0 0 100% 0)', y: 10 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.36, ease: 'power3.out' },
            0.22,
          )
          .fromTo(
            '.go-meta',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.3, stagger: 0.06, ease: 'power2.out' },
            0.34,
          );
      } else if (mode === 'MAFIA_WIN') {
        const strokes = scopeRef.current?.querySelectorAll<SVGGeometryElement>('.go-stroke') ?? [];
        strokes.forEach((s) => {
          const len = s.getTotalLength();
          gsap.set(s, { strokeDasharray: len, strokeDashoffset: len });
        });
        tl.fromTo(
          '.go-slash',
          { scaleX: 0, opacity: 0.85 },
          { scaleX: 1, opacity: 0, duration: 0.48, ease: 'power3.out' },
          0,
        )
          .fromTo(
            '.go-crest',
            { scale: 1.24, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.34, ease: 'back.out(1.9)' },
            0.04,
          )
          .to(strokes, { strokeDashoffset: 0, duration: 0.48, stagger: 0.08, ease: 'power2.out' }, 0.08)
          .fromTo(
            '.go-wave',
            { scale: 0.55, opacity: 0.78 },
            { scale: 2.35, opacity: 0, duration: 0.68, stagger: 0.1, ease: 'power2.out' },
            0.08,
          )
          .fromTo(
            '.go-outcome',
            { scale: 1.28, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(1.8)' },
            0.18,
          )
          .fromTo(
            '.go-title',
            { clipPath: 'inset(0 0 100% 0)', y: 10 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.36, ease: 'power3.out' },
            0.22,
          )
          .fromTo(
            '.go-meta',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.3, stagger: 0.06, ease: 'power2.out' },
            0.34,
          );
      } else if (mode === 'CITY_LOSE') {
        const crack = scopeRef.current?.querySelector<SVGGeometryElement>('.go-crack');
        if (crack) {
          const len = crack.getTotalLength();
          gsap.set(crack, { strokeDasharray: len, strokeDashoffset: len });
        }
        tl.fromTo(
          '.go-crest',
          { scale: 0.9, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.24, ease: 'power2.out' },
          0,
        );
        if (crack) {
          tl.to(crack, { strokeDashoffset: 0, duration: 0.18, ease: 'power4.in' }, 0.12);
        }
        tl.to('.go-split-left', { x: -10, y: 4, rotation: -11, transformOrigin: 'center center', duration: 0.42, ease: 'power3.out' }, 0.22)
          .to('.go-split-right', { x: 10, y: 6, rotation: 11, transformOrigin: 'center center', duration: 0.42, ease: 'power3.out' }, 0.22)
          .to('.go-hero', { x: 4, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.22)
          .to('.go-hero', { x: 0, duration: 0.05 }, 0.4)
          .fromTo(
            '.go-outcome',
            { scale: 1.5, rotation: -4, opacity: 0 },
            { scale: 1, rotation: 0, opacity: 1, duration: 0.3, ease: 'power4.out' },
            0.24,
          )
          .fromTo(
            '.go-title',
            { opacity: 0, y: 8 },
            { opacity: 1, y: 0, duration: 0.34, ease: 'power2.out' },
            0.34,
          )
          .fromTo(
            '.go-meta',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, stagger: 0.06, ease: 'power2.out' },
            0.44,
          );
      } else if (mode === 'MAFIA_LOSE') {
        const crack = scopeRef.current?.querySelector<SVGGeometryElement>('.go-crack');
        if (crack) {
          const len = crack.getTotalLength();
          gsap.set(crack, { strokeDasharray: len, strokeDashoffset: len });
        }
        tl.fromTo(
          '.go-crest',
          { scale: 0.94, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.24, ease: 'power2.out' },
          0,
        );
        if (crack) {
          tl.to(crack, { strokeDashoffset: 0, duration: 0.2, ease: 'power4.in' }, 0.12);
        }
        tl.to('.go-split-left', { x: -6, y: 8, rotation: -6, transformOrigin: 'center bottom', duration: 0.46, ease: 'power3.out' }, 0.24)
          .to('.go-split-right', { x: 6, y: 8, rotation: 6, transformOrigin: 'center bottom', duration: 0.46, ease: 'power3.out' }, 0.24)
          .to('.go-hero', { y: 4, duration: 0.06, ease: 'power2.out' }, 0.24)
          .to('.go-hero', { y: 0, duration: 0.1, ease: 'power2.out' }, 0.3)
          .fromTo(
            '.go-outcome',
            { scale: 1.4, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.3, ease: 'power3.out' },
            0.26,
          )
          .fromTo(
            '.go-title',
            { opacity: 0, y: 8 },
            { opacity: 1, y: 0, duration: 0.34, ease: 'power2.out' },
            0.34,
          )
          .fromTo(
            '.go-meta',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, stagger: 0.06, ease: 'power2.out' },
            0.44,
          );
      } else if (mode === 'JESTER_WIN') {
        const strokes = scopeRef.current?.querySelectorAll<SVGGeometryElement>('.go-stroke') ?? [];
        strokes.forEach((s) => {
          const len = s.getTotalLength();
          gsap.set(s, { strokeDasharray: len, strokeDashoffset: len });
        });
        tl.fromTo(
          '.go-crest',
          { scale: 0.55, rotation: -12, opacity: 0 },
          { scale: 1, rotation: 0, opacity: 1, duration: 0.42, ease: 'back.out(2.1)' },
          0,
        )
          .to(strokes, { strokeDashoffset: 0, duration: 0.5, stagger: 0.08, ease: 'power2.out' }, 0.08)
          .fromTo(
            '.go-wave',
            { scale: 0.55, opacity: 0.78 },
            { scale: 2.35, opacity: 0, duration: 0.68, stagger: 0.1, ease: 'power2.out' },
            0.08,
          )
          .fromTo(
            '.go-outcome',
            { scale: 1.24, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(1.8)' },
            0.18,
          )
          .fromTo(
            '.go-title',
            { clipPath: 'inset(0 0 100% 0)', y: 10 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.36, ease: 'power3.out' },
            0.22,
          )
          .fromTo(
            '.go-meta',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.3, stagger: 0.06, ease: 'power2.out' },
            0.34,
          );
      } else if (mode === 'JESTER_LOSE') {
        const crack = scopeRef.current?.querySelector<SVGGeometryElement>('.go-crack');
        if (crack) {
          const len = crack.getTotalLength();
          gsap.set(crack, { strokeDasharray: len, strokeDashoffset: len });
        }
        tl.fromTo(
          '.go-crest',
          { scale: 0.92, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.24, ease: 'power2.out' },
          0,
        );
        if (crack) {
          tl.to(crack, { strokeDashoffset: 0, duration: 0.18, ease: 'power4.in' }, 0.12);
        }
        tl.fromTo(
          '.go-outcome',
          { scale: 1.38, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.28, ease: 'power3.out' },
          0.22,
        )
          .fromTo(
            '.go-title',
            { opacity: 0, y: 8 },
            { opacity: 1, y: 0, duration: 0.32, ease: 'power2.out' },
            0.32,
          )
          .fromTo(
            '.go-meta',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, stagger: 0.06, ease: 'power2.out' },
            0.42,
          );
      } else {
        tl.fromTo(
          '.go-hero',
          { y: 10, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.32, ease: 'power2.out' },
          0,
        );
      }

      if (!castAnimatedRef.current) {
        castAnimatedRef.current = true;
        tl.fromTo(
          '.go-cast-row',
          { y: 8, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.26, stagger: 0.035, ease: 'power2.out' },
          0.42,
        );
      }
    },
    { scope: scopeRef, dependencies: [roomCode, phaseVersion, mode, Boolean(gameOver)] },
  );

  if (!gameOver) {
    return null;
  }

  const isWin = mode === 'CITY_WIN' || mode === 'MAFIA_WIN' || mode === 'JESTER_WIN';
  const hasTimeline = gameOver.nightRecords.length > 0 || gameOver.voteHistory.length > 0;
  const killerCount = gameOver.players.filter((p) => p.role === 'KILLER').length;

  const lastEvent = snapshot.publicHistory.at(-1);
  const finalVictim =
    gameOver.winner === 'MAFIA' && lastEvent?.kind === 'NIGHT_OUTCOME'
      ? lastEvent.eliminatedPlayerName
      : null;

  const heading =
    gameOver.winner === 'CITY'
      ? 'City wins'
      : gameOver.winner === 'MAFIA'
        ? 'Mafia wins'
        : gameOver.winner === 'JESTER'
          ? 'Jester wins'
          : 'Game ended';

  const outcomeLabel =
    mode === 'HOST_ENDED' ? 'Match stopped' : isWin ? 'Victory' : 'Defeated';

  const subtitle =
    mode === 'CITY_WIN'
      ? killerCount === 1
        ? 'The Killer has been exposed.'
        : `All ${killerCount} Killers have been exposed.`
      : mode === 'CITY_LOSE'
        ? me.team === 'JESTER'
          ? 'The City won before you were voted out.'
          : 'Your cover was blown.'
        : mode === 'MAFIA_WIN'
          ? finalVictim
            ? `${finalVictim} was eliminated on the final night.`
            : 'The Mafia took over the city.'
          : mode === 'MAFIA_LOSE'
            ? me.team === 'JESTER'
              ? 'The Mafia won before you were voted out.'
              : 'The Mafia took over the city.'
            : mode === 'JESTER_WIN'
              ? 'You fooled everyone into voting you out.'
              : mode === 'JESTER_LOSE'
                ? 'The town voted out the Jester.'
                : 'Ended early by the host.';

  const playerNameById = new Map<string, string>(
    gameOver.players.map((p) => [p.id, p.displayName]),
  );

  const handlePlayAgain = async () => {
    if (restarting) return;
    setError(null);
    setRestarting(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_PLAY_AGAIN, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setRestarting(false);
    }
  };

  const burstColor =
    mode === 'CITY_WIN'
      ? 'bg-success-ink'
      : mode === 'JESTER_WIN'
        ? 'bg-jester-ink'
        : 'bg-ochre';

  return (
    <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
      <header className="go-chrome flex shrink-0 items-center justify-between gap-2 px-4 py-2">
        <button
          type="button"
          disabled={leaving}
          aria-label="Leave room"
          onClick={() => {
            if (leaving) return;
            setLeaving(true);
            void onLeaveRoom().finally(() => setLeaving(false));
          }}
          className="tactile-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-[13px] font-medium whitespace-nowrap text-stone hover:border-edge hover:text-bone disabled:opacity-45"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          Leave
        </button>

        {me.isHost ? (
          <button
            type="button"
            aria-label="Host controls"
            onClick={onOpenHostMenu}
            className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
          >
            <Settings2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <div className="h-11 w-11" aria-hidden="true" />
        )}
      </header>

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <section className="go-hero flex flex-col items-center pt-4 pb-6 text-center">
          <div className="relative flex h-24 w-28 items-center justify-center">
            {mode === 'MAFIA_WIN' && (
              <div
                aria-hidden="true"
                className="go-slash pointer-events-none absolute top-1/2 -right-8 -left-8 h-[2px] origin-left -rotate-12 bg-vermilion opacity-0"
              />
            )}

            {isWin && (
              <>
                <span
                  aria-hidden="true"
                  className={`go-wave pointer-events-none absolute h-16 w-16 rounded-full border opacity-0 ${
                    mode === 'CITY_WIN'
                      ? 'border-success-ink'
                      : mode === 'JESTER_WIN'
                        ? 'border-jester-ink'
                        : 'border-danger-ink'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className="go-wave pointer-events-none absolute h-16 w-16 rounded-full border border-ochre opacity-0"
                />
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  {WIN_BURST_PIECES.map((piece, idx) => (
                    <span
                      key={idx}
                      style={
                        {
                          '--bx': piece.dx,
                          '--by': piece.dy,
                          '--br': piece.rot,
                          animationDelay: piece.delay,
                        } as CSSProperties
                      }
                      className={`go-burst-piece absolute h-1.5 w-2 rounded-[1px] ${
                        idx % 3 === 0 ? 'bg-bone' : burstColor
                      }`}
                    />
                  ))}
                </div>
              </>
            )}

            <div className="go-crest relative z-10 flex items-center justify-center">
              {mode === 'CITY_WIN' && (
                <div className="flex h-[76px] w-[76px] items-center justify-center rounded-[16px] border border-success-border bg-success-surface shadow-card-doctor">
                  <svg width="48" height="48" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                    <path
                      className="go-stroke"
                      d="M32 8 52 15v15c0 13.5-8.5 22.8-20 26-11.5-3.2-20-12.5-20-26V15L32 8Z"
                      stroke="#9ad8b4"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                    <path
                      className="go-stroke"
                      d="M21 36 24 25l5.5 5.5L32 24l2.5 6.5L40 25l3 11H21Z"
                      stroke="#ead2a7"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              )}

              {mode === 'MAFIA_WIN' && (
                <div className="flex h-[76px] w-[84px] items-center justify-center rounded-[16px] border border-danger-border bg-danger-surface shadow-card-killer">
                  <svg width="64" height="58" viewBox="0 0 88 80" fill="none" aria-hidden="true">
                    <path
                      className="go-stroke"
                      d="M24 28 28 14l10 8 6-10 6 10 10-8 4 14H24Z"
                      stroke="#ead2a7"
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                    />
                    <path
                      className="go-stroke"
                      d="M14 41q15-8 30 5 15-13 30-5-2 24-30 28Q16 65 14 41Z"
                      stroke="#f2a99c"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              )}

              {mode === 'CITY_LOSE' && (
                <svg width="108" height="76" viewBox="0 0 132 92" aria-hidden="true">
                  <g className="go-split-left" fill="#9e3f35" fillRule="evenodd">
                    <path d="M18 32q20-10 48 9l-8 16 7 6-10 15Q19 78 18 32Zm12 12q8 19 25 14-8-13-25-14Z" />
                  </g>
                  <g className="go-split-right" fill="#7a342e" fillRule="evenodd">
                    <path d="M114 32q-20-10-43 9l-9 14 7 6-7 17 15-1q36 1 37-45Zm-12 12q-8 19-25 14 8-13 25-14Z" />
                  </g>
                  <path
                    className="go-crack"
                    d="m74 10-12 20 5 11-11 20 8 11-12 20"
                    fill="none"
                    stroke="#ead2a7"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}

              {mode === 'MAFIA_LOSE' && (
                <svg width="80" height="76" viewBox="0 0 96 92" fill="none" aria-hidden="true">
                  <g className="go-split-left">
                    <path
                      d="M48 10 16 21v23c0 20 12.6 33.4 32 39l-5-16 8-14-7-13 6-14-2-16Z"
                      fill="#1b1916"
                      stroke="#857d72"
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                    />
                  </g>
                  <g className="go-split-right">
                    <path
                      d="M48 10l32 11v23c0 20-12.6 33.4-32 39l-5-16 8-14-7-13 6-14-2-16Z"
                      fill="#1b1916"
                      stroke="#6b645a"
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                    />
                  </g>
                  <path
                    className="go-crack"
                    d="M48 8l2 18-6 14 7 13-8 14 5 18"
                    stroke="#c2bab0"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}

              {mode === 'JESTER_WIN' && (
                <div className="flex h-[76px] w-[80px] items-center justify-center rounded-[16px] border border-jester-border bg-jester-surface shadow-card-jester">
                  <svg width="52" height="52" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                    <path
                      className="go-stroke"
                      d="M18 46h28M20 46c0-11-3-21-9-26 6 1 11 5 14 11 2-8 4-15 7-18 3 3 5 10 7 18 3-6 8-10 14-11-6 5-9 15-9 26"
                      stroke="#d9b8f2"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle className="go-stroke" cx="10" cy="19" r="3" stroke="#ead2a7" strokeWidth="2" />
                    <circle className="go-stroke" cx="32" cy="11" r="3" stroke="#ead2a7" strokeWidth="2" />
                    <circle className="go-stroke" cx="54" cy="19" r="3" stroke="#ead2a7" strokeWidth="2" />
                  </svg>
                </div>
              )}

              {mode === 'JESTER_LOSE' && (
                <div className="flex h-[76px] w-[80px] items-center justify-center rounded-[16px] border border-edge bg-surface shadow-surface">
                  <svg width="52" height="52" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                    <path
                      d="M18 46h28M20 46c0-11-3-21-9-26 6 1 11 5 14 11 2-8 4-15 7-18 3 3 5 10 7 18 3-6 8-10 14-11-6 5-9 15-9 26"
                      stroke="#9e968b"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      className="go-crack"
                      d="M35 8 28 24l6 8-7 16"
                      stroke="#ead2a7"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              )}

              {mode === 'HOST_ENDED' && (
                <div className="flex h-16 w-16 items-center justify-center rounded-[16px] border border-ochre-border bg-ochre-surface text-ochre shadow-card-police">
                  <Square className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
                </div>
              )}
            </div>
          </div>

          <p
            className={`go-outcome mt-3 text-[12px] font-semibold tracking-[0.12em] uppercase ${
              mode === 'CITY_WIN'
                ? 'text-success-ink'
                : mode === 'MAFIA_WIN'
                  ? 'text-danger-ink'
                  : mode === 'JESTER_WIN'
                    ? 'text-jester-ink'
                    : mode === 'HOST_ENDED'
                      ? 'text-ochre'
                      : 'text-stone'
            }`}
          >
            {outcomeLabel}
          </p>

          <h1 className="go-title mt-2 font-display text-balance text-[clamp(32px,10vw,42px)] leading-[1.06] font-bold text-bone">
            {heading}
          </h1>

          <p className="go-meta mt-2 max-w-[300px] break-words text-[15px] leading-snug text-stone">
            {subtitle}
          </p>

          <p className="go-meta tabular-nums mt-3 text-[12px] font-medium text-dim">
            {formatDuration(gameOver.durationSec)} across {gameOver.totalNights} night
            {gameOver.totalNights !== 1 ? 's' : ''}
          </p>
        </section>

        {hasTimeline && (
          <div
            role="tablist"
            aria-label="Game summary views"
            className="mb-4 grid grid-cols-2 gap-1 rounded-panel border border-hairline bg-surface p-1"
          >
            <button
              ref={(el) => {
                tabRefs.current[0] = el;
              }}
              id="go-tab-cast"
              type="button"
              role="tab"
              aria-selected={activeTab === 'cast'}
              aria-controls="go-tabpanel"
              tabIndex={activeTab === 'cast' ? 0 : -1}
              onKeyDown={(e) => {
                const nextIdx = getNextRovingIndex(0, 2, e.key, 'horizontal');
                if (nextIdx === null) return;
                e.preventDefault();
                setActiveTab(nextIdx === 0 ? 'cast' : 'timeline');
                tabRefs.current[nextIdx]?.focus();
              }}
              onClick={() => setActiveTab('cast')}
              className={`tactile-press min-h-[44px] cursor-pointer rounded-[8px] px-3 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'cast'
                  ? 'bg-bone text-canvas'
                  : 'text-stone hover:text-bone'
              }`}
            >
              Cast
            </button>
            <button
              ref={(el) => {
                tabRefs.current[1] = el;
              }}
              id="go-tab-timeline"
              type="button"
              role="tab"
              aria-selected={activeTab === 'timeline'}
              aria-controls="go-tabpanel"
              tabIndex={activeTab === 'timeline' ? 0 : -1}
              onKeyDown={(e) => {
                const nextIdx = getNextRovingIndex(1, 2, e.key, 'horizontal');
                if (nextIdx === null) return;
                e.preventDefault();
                setActiveTab(nextIdx === 0 ? 'cast' : 'timeline');
                tabRefs.current[nextIdx]?.focus();
              }}
              onClick={() => setActiveTab('timeline')}
              className={`tactile-press min-h-[44px] cursor-pointer rounded-[8px] px-3 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'timeline'
                  ? 'bg-bone text-canvas'
                  : 'text-stone hover:text-bone'
              }`}
            >
              Timeline
            </button>
          </div>
        )}

        {activeTab === 'cast' && (
          <section id="go-tabpanel" role="tabpanel" aria-labelledby="go-tab-cast" aria-label="All roles">
            <ul className="divide-y divide-hairline overflow-hidden rounded-[16px] border border-hairline bg-surface">
              {gameOver.players.map((p) => {
                const roleStyle = ROLE_STYLES[p.role];
                const initial = (p.displayName.trim()[0] ?? '?').toUpperCase();
                const statusLabel = p.isAlive
                  ? 'Alive'
                  : p.eliminatedAtPhase && p.eliminatedAtNight !== null
                    ? `${p.eliminatedAtPhase === 'NIGHT' ? 'Night' : 'Day'} ${p.eliminatedAtNight}`
                    : 'Out';

                return (
                  <li key={p.id} className="go-cast-row flex min-h-[58px] items-center gap-3 px-4 py-2">
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold ${roleStyle.avatar}`}
                    >
                      {initial}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[15px] leading-snug font-medium text-bone">
                        {p.displayName}
                      </p>
                      <p className={`text-[12px] font-semibold ${roleStyle.text}`}>
                        {roleStyle.label}
                      </p>
                    </div>

                    <span
                      className={`tabular-nums shrink-0 text-right text-[12px] font-medium ${
                        p.isAlive ? 'text-success-ink' : 'text-dim'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {activeTab === 'timeline' && hasTimeline && (
          <div id="go-tabpanel" role="tabpanel" aria-labelledby="go-tab-timeline" className="space-y-6">
            {gameOver.nightRecords.length > 0 && (
              <section>
                <h2 className="mb-2 px-1 text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
                  Night outcomes
                </h2>
                <div className="divide-y divide-hairline overflow-hidden rounded-[16px] border border-hairline bg-surface">
                  {gameOver.nightRecords.map((rec) => (
                    <div key={rec.nightNumber} className="space-y-1.5 px-4 py-3 text-[13px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="tabular-nums font-semibold text-bone">
                          Night {rec.nightNumber}
                        </span>
                        {rec.wasSaved && (
                          <span className="text-[12px] font-semibold text-success-ink">
                            Save blocked kill
                          </span>
                        )}
                      </div>

                      <div className="flex items-start justify-between gap-3">
                        <span className="text-dim">Target</span>
                        <span className="min-w-0 break-words text-right font-medium text-bone">
                          {rec.killerTargetName ?? 'None'}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-3">
                        <span className="text-dim">Doctor</span>
                        <span className="min-w-0 break-words text-right font-medium text-stone">
                          {rec.savedTargetNames.length > 0
                            ? rec.savedTargetNames.join(', ')
                            : 'No save'}
                        </span>
                      </div>

                      {rec.policeInvestigations.map((inv, idx) => (
                        <div key={idx} className="flex items-start justify-between gap-3">
                          <span className="min-w-0 break-words text-dim">
                            {inv.policeName} checked{' '}
                            <span className="text-stone">{inv.targetName}</span>
                          </span>
                          <span
                            className={`shrink-0 font-semibold ${
                              inv.isKiller ? 'text-danger-ink' : 'text-success-ink'
                            }`}
                          >
                            {inv.isKiller ? 'Killer' : 'Clear'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {gameOver.voteHistory.length > 0 && (
              <section>
                <h2 className="mb-2 px-1 text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
                  Vote history
                </h2>
                <div className="divide-y divide-hairline overflow-hidden rounded-[16px] border border-hairline bg-surface">
                  {gameOver.voteHistory.map((entry, idx) => {
                    const tallyEntries = entry.voteTally
                      ? Object.entries(entry.voteTally).sort((a, b) => b[1] - a[1])
                      : [];
                    return (
                      <div
                        key={`${entry.number}-${entry.voteRound ?? idx}`}
                        className="px-4 py-3 text-[13px]"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="tabular-nums text-[12px] font-semibold text-ochre">
                            Day {entry.number}, Round {entry.voteRound ?? 1}
                          </span>
                        </div>

                        <p className="mt-1 break-words text-[15px] font-semibold text-bone">
                          {entry.eliminatedPlayerName
                            ? `${entry.eliminatedPlayerName} voted out`
                            : 'Nobody eliminated'}
                        </p>

                        {tallyEntries.length > 0 && (
                          <p className="mt-1 break-words tabular-nums text-[12px] leading-relaxed text-stone">
                            {tallyEntries
                              .map(([id, count]) => {
                                const label =
                                  id === 'SKIP' ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                                return `${label} ${count}`;
                              })
                              .join(', ')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <p className="px-1 text-left text-[12px] text-dim">
              Private Killer taps are never saved or shown.
            </p>
          </div>
        )}
      </div>

      <footer className="go-chrome safe-bottom shrink-0 border-t border-hairline bg-canvas px-4 pt-3">
        {error && (
          <p
            role="alert"
            className="animate-shake-x mb-2 flex items-center gap-2 text-[13px] font-medium text-danger-ink"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}
        {me.isHost ? (
          <Button
            variant="bone"
            loading={restarting}
            onClick={() => {
              void handlePlayAgain();
            }}
          >
            Play again
          </Button>
        ) : (
          <div className="space-y-2">
            <p className="text-center text-[12px] text-stone">
              Waiting for the host to start a new game.
            </p>
            <Button
              variant="outline"
              loading={leaving}
              onClick={() => {
                if (leaving) return;
                setLeaving(true);
                void onLeaveRoom().finally(() => setLeaving(false));
              }}
            >
              Leave room
            </Button>
          </div>
        )}
      </footer>
    </div>
  );
}
