import { useRef, useState, type CSSProperties } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, EyeOff, Gavel, ShieldCheck, Skull, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, VOTE_RESOLUTION_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { prefersReducedMotion, shouldPlayMotionOnce } from '../components/motion.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

const CAUGHT_BURST = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2;
  const dist = i % 2 === 0 ? 78 : 54;
  return {
    dx: `${Math.round(Math.cos(angle) * dist)}px`,
    dy: `${Math.round(Math.sin(angle) * dist * 0.68)}px`,
    rot: `${(i % 2 === 0 ? 1 : -1) * (80 + (i % 3) * 35)}deg`,
    delay: `${(i % 3) * 30}ms`,
  };
});

export interface VoteResultScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

function getNoEliminationReasonText(
  reason: ClientGameSnapshot['publicHistory'][number]['noEliminationReason'],
): string {
  switch (reason) {
    case 'SKIP':
      return 'Skip won or tied for the most votes.';
    case 'DOUBLE_TIE':
      return 'The revote ended in a tie.';
    case 'NO_VOTES':
      return 'No votes were cast before time ran out.';
    default:
      return 'No elimination this round.';
  }
}

export function VoteResultScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: VoteResultScreenProps) {
  const { roomCode, publicHistory, players, roundNumber, config, me, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const scopeRef = useRef<HTMLDivElement>(null);

  const [continuing, setContinuing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const outcome =
    [...publicHistory]
      .reverse()
      .find((entry) => entry.kind === 'DAY_VOTE' && entry.number === roundNumber) ??
    [...publicHistory].reverse().find((entry) => entry.kind === 'DAY_VOTE') ??
    null;

  const eliminatedId = outcome?.eliminatedPlayerId ?? null;
  const eliminatedName = outcome?.eliminatedPlayerName ?? null;
  const playerNameById = new Map(players.map((p) => [p.id, p.displayName]));
  const tallyEntries = outcome?.voteTally
    ? Object.entries(outcome.voteTally).sort((a, b) => b[1] - a[1])
    : [];
  const maxVotes = tallyEntries[0]?.[1] ?? 1;

  // Use only public evidence: masked votes look identical for every role
  const verdictKind: 'caught' | 'notKiller' | 'masked' | 'none' =
    eliminatedName && outcome
      ? config.gameMode === 'CLASSIC'
        ? outcome.revealedRole === 'KILLER'
          ? 'caught'
          : 'notKiller'
        : 'masked'
      : 'none';

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const key = `verdict:${roomCode}:${roundNumber}:${eliminatedId ?? 'none'}:${verdictKind}`;
      if (!shouldPlayMotionOnce(key)) return;

      const tl = gsap.timeline();
      tl.fromTo(
        '.vr-chrome',
        { opacity: 0.5 },
        { opacity: 1, duration: 0.42, ease: 'power2.out' },
        0.18,
      );
      if (verdictKind === 'caught') {
        tl.fromTo(
          '.vr-rule',
          { scaleX: 0 },
          { scaleX: 1, duration: 0.26, ease: 'power3.out' },
          0,
        )
          .fromTo(
            '.vr-icon',
            { scale: 0.65, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(2)' },
            0.04,
          )
          .fromTo(
            '.vr-ring',
            { scale: 0.5, opacity: 0.78 },
            { scale: 2.2, opacity: 0, duration: 0.56, ease: 'power2.out' },
            0.08,
          )
          .fromTo(
            '.vr-ring-outer',
            { scale: 0.6, opacity: 0.65 },
            { scale: 2.55, opacity: 0, duration: 0.68, ease: 'power2.out' },
            0.14,
          )
          .fromTo(
            '.vr-eyebrow',
            { scale: 1.45, rotation: -5, opacity: 0 },
            { scale: 1, rotation: -1, opacity: 1, duration: 0.28, ease: 'back.out(1.9)' },
            0.1,
          )
          .to('.vr-stage', { x: 3.5, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.14)
          .to('.vr-stage', { x: 0, duration: 0.05 }, 0.32)
          .fromTo(
            '.vr-title',
            { clipPath: 'inset(0 0 100% 0)', y: 8 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.32, ease: 'power3.out' },
            0.18,
          );
      } else if (verdictKind === 'notKiller') {
        tl.fromTo(
          '.vr-icon',
          { y: -16, scale: 1.12, opacity: 0 },
          { y: 0, scale: 1, opacity: 1, duration: 0.26, ease: 'power4.in' },
          0,
        )
          .to('.vr-stage', { y: 3, duration: 0.05, ease: 'power2.out' }, 0.26)
          .to('.vr-stage', { y: 0, duration: 0.09, ease: 'power2.out' }, 0.31)
          .fromTo(
            '.vr-eyebrow',
            { opacity: 0, y: 6 },
            { opacity: 1, y: 0, duration: 0.24, ease: 'power2.out' },
            0.22,
          )
          .fromTo(
            '.vr-title',
            { opacity: 0, y: 8 },
            { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out' },
            0.28,
          );
      } else if (verdictKind === 'masked') {
        // Strictly identical neutral veil reveal regardless of actual role
        tl.fromTo(
          '.vr-icon',
          { scale: 0.88, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.3, ease: 'power2.out' },
          0,
        ).fromTo(
          '.vr-title',
          { clipPath: 'inset(0 0 100% 0)', y: 6 },
          { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.36, ease: 'power3.out' },
          0.12,
        );
      } else {
        tl.fromTo(
          '.vr-icon',
          { scale: 0.9, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.3, ease: 'power2.out' },
          0,
        ).fromTo(
          '.vr-title',
          { y: 6, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.28, ease: 'power2.out' },
          0.1,
        );
      }

      tl.fromTo(
        '.vr-bar-fill',
        { scaleX: 0 },
        { scaleX: 1, duration: 0.42, stagger: 0.06, ease: 'power3.out' },
        0.24,
      );
    },
    { scope: scopeRef, dependencies: [roomCode, roundNumber, eliminatedId, verdictKind, tallyEntries.length] },
  );

  const handleContinue = async () => {
    if (continuing) return;
    setError(null);
    setContinuing(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setContinuing(false);
    }
  };

  const verdictEyebrow =
    verdictKind === 'caught'
      ? 'Killer caught'
      : verdictKind === 'notKiller'
        ? 'Not a Killer'
        : verdictKind === 'masked'
          ? 'Voted out'
          : 'No elimination';

  return (
    <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={VOTE_RESOLUTION_MS / 1000}
        accent={verdictKind === 'caught' ? 'vermilion' : 'ochre'}
      />

      <header className="vr-chrome flex shrink-0 items-center justify-between gap-2 px-4 py-2">
        <span className="text-[12px] font-semibold tracking-[0.1em] text-stone uppercase">
          Day {roundNumber}
        </span>

        <div className="flex shrink-0 items-center gap-2">
          {onOpenRolePeek && (
            <button
              type="button"
              onClick={onOpenRolePeek}
              className="tactile-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-[13px] font-medium whitespace-nowrap text-stone hover:border-edge hover:text-bone"
            >
              <EyeOff className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              My role
            </button>
          )}
          {me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
            >
              <Settings2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <section role="status" className="vr-stage flex flex-col items-center px-2 pt-4 pb-4 text-center">
          <div className="relative mb-4 flex h-14 w-14 items-center justify-center">
            {verdictKind === 'caught' && (
              <>
                <span
                  aria-hidden="true"
                  className="vr-ring pointer-events-none absolute inset-0 rounded-full border border-ochre opacity-0"
                />
                <span
                  aria-hidden="true"
                  className="vr-ring-outer pointer-events-none absolute inset-0 rounded-full border border-vermilion opacity-0"
                />
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  {CAUGHT_BURST.map((p, idx) => (
                    <span
                      key={idx}
                      style={
                        {
                          '--bx': p.dx,
                          '--by': p.dy,
                          '--br': p.rot,
                          animationDelay: p.delay,
                        } as CSSProperties
                      }
                      className={`go-burst-piece absolute h-1.5 w-2 rounded-[1px] ${
                        idx % 2 === 0 ? 'bg-ochre' : 'bg-danger-ink'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}

            <div
              className={`vr-icon relative z-10 flex h-14 w-14 items-center justify-center rounded-[16px] border ${
                verdictKind === 'caught'
                  ? 'border-danger-border bg-danger-surface text-danger-ink shadow-card-killer'
                  : verdictKind === 'none'
                    ? 'border-ochre-border bg-ochre-surface text-ochre shadow-card-police'
                    : 'border-edge bg-surface text-ochre shadow-surface'
              }`}
            >
              {verdictKind === 'caught' ? (
                <Skull className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              ) : verdictKind === 'none' ? (
                <ShieldCheck className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Gavel className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              )}
            </div>
          </div>

          <p
            className={`vr-eyebrow inline-block text-[12px] font-semibold tracking-[0.12em] uppercase ${
              verdictKind === 'caught' ? 'text-danger-ink' : 'text-ochre'
            }`}
          >
            {verdictEyebrow}
          </p>

          <h1
            className={`vr-title mt-3 font-display text-balance break-words text-[clamp(32px,10.5vw,44px)] leading-[1.06] font-semibold ${
              verdictKind === 'caught' ? 'text-danger-ink' : 'text-bone'
            }`}
          >
            {eliminatedName ?? 'Nobody voted out'}
          </h1>

          <div
            aria-hidden="true"
            className={`vr-rule my-5 h-[1px] w-16 origin-center ${
              verdictKind === 'caught' ? 'bg-vermilion' : 'bg-ochre-border'
            }`}
          />

          <p className="max-w-[300px] text-[15px] leading-relaxed text-stone">
            {verdictKind === 'caught'
              ? 'Voted out by the city — they were a Killer.'
              : verdictKind === 'notKiller'
                ? 'The city missed — exact role stays hidden.'
                : verdictKind === 'masked'
                  ? 'Voted out — roles stay hidden until game over.'
                  : getNoEliminationReasonText(outcome?.noEliminationReason)}
          </p>
        </section>

        {tallyEntries.length > 0 && (
          <section className="mt-6">
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
                Vote tally
              </h2>
              {!outcome?.voteBreakdown && (
                <span className="text-[12px] text-dim">Anonymous</span>
              )}
            </div>

            <div className="divide-y divide-hairline overflow-hidden rounded-[16px] border border-hairline bg-surface">
              {tallyEntries.map(([id, count]) => {
                const isSkip = id === 'SKIP';
                const label = isSkip ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                const isEliminated = eliminatedId !== null && id === eliminatedId;
                const isWinningSkip =
                  eliminatedId === null && isSkip && outcome?.noEliminationReason === 'SKIP';
                const voterIds = outcome?.voteBreakdown?.[id] ?? [];
                const voterNames = voterIds
                  .map((vId) => playerNameById.get(vId) ?? 'Unknown')
                  .join(', ');
                const share = maxVotes > 0 ? Math.max(8, Math.round((count / maxVotes) * 100)) : 0;

                return (
                  <div
                    key={id}
                    className={`px-4 py-3 ${
                      isEliminated
                        ? 'bg-danger-surface'
                        : isWinningSkip
                          ? 'bg-ochre-surface'
                          : 'bg-surface'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 text-[15px]">
                      <span
                        className={`min-w-0 break-words ${
                          isEliminated || isWinningSkip
                            ? 'font-semibold text-bone'
                            : 'font-medium text-stone'
                        }`}
                      >
                        {label}
                      </span>
                      <span
                        className={`shrink-0 font-mono tabular-nums text-[13px] font-semibold ${
                          isEliminated
                            ? 'text-danger-ink'
                            : isWinningSkip
                              ? 'text-ochre'
                              : 'text-stone'
                        }`}
                      >
                        {count} vote{count !== 1 ? 's' : ''}
                      </span>
                    </div>

                    <div aria-hidden="true" className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                      <div
                        className={`vr-bar-fill h-full origin-left rounded-full ${
                          isEliminated
                            ? 'bg-vermilion'
                            : isWinningSkip
                              ? 'bg-ochre'
                              : 'bg-control'
                        }`}
                        style={{ width: `${share}%` }}
                      />
                    </div>

                    {voterNames.length > 0 && (
                      <p className="mt-1.5 break-words text-[12px] leading-snug text-dim">
                        {voterNames}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <footer className="vr-chrome safe-bottom shrink-0 border-t border-hairline bg-canvas px-4 pt-3">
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
          <div className="space-y-2">
            <Button
              variant="bone"
              loading={continuing}
              onClick={() => {
                void handleContinue();
              }}
            >
              Continue
            </Button>
            <p className="tabular-nums text-center text-[12px] text-dim">
              Continuing in {secondsLeft}s
            </p>
          </div>
        ) : (
          <p className="tabular-nums py-2 text-center text-[13px] text-stone">
            Continuing in {secondsLeft}s
          </p>
        )}
      </footer>
    </div>
  );
}
