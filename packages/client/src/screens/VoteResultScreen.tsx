import { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, EyeOff, Gavel, ShieldCheck, Skull, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, VOTE_RESOLUTION_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface VoteResultScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

const VICTORY_SHARDS = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2 + (i % 2 === 0 ? 0.06 : -0.05);
  const dist = i % 3 === 0 ? 112 : i % 3 === 1 ? 82 : 60;
  return {
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist * 0.65),
    rot: (i % 2 === 0 ? 1 : -1) * (100 + (i % 4) * 40),
    color: i % 3 === 0 ? '#ead2a7' : i % 3 === 1 ? '#ef6f62' : '#f4efe4',
  };
});

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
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
  const { publicHistory, players, roundNumber, config, me, phaseEndsAt, isPaused } = snapshot;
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

      const tl = gsap.timeline();
      tl.fromTo(
        '.vr-stamp',
        { scale: verdictKind === 'none' ? 0.92 : 1.9, rotation: verdictKind === 'none' ? 0 : -8, opacity: 0 },
        {
          scale: 1,
          rotation: verdictKind === 'none' ? 0 : -2,
          opacity: 1,
          duration: 0.36,
          ease: verdictKind === 'none' ? 'power3.out' : 'back.out(1.7)',
        },
        0.08,
      );

      if (verdictKind === 'caught') {
        tl.fromTo(
          '.vr-ring',
          { scale: 0.35, opacity: 0.85 },
          { scale: 2.5, opacity: 0, duration: 0.82, ease: 'power2.out' },
          0.16,
        )
          .fromTo(
            '.vr-shard',
            { x: 0, y: 0, scale: 0, rotation: 0, opacity: 1 },
            {
              x: (i: number) => VICTORY_SHARDS[i]?.dx ?? 0,
              y: (i: number) => VICTORY_SHARDS[i]?.dy ?? 0,
              rotation: (i: number) => VICTORY_SHARDS[i]?.rot ?? 0,
              scale: 1,
              opacity: 0,
              duration: 0.95,
              stagger: { amount: 0.1, from: 'center' },
              ease: 'power3.out',
            },
            0.16,
          )
          .to('.vr-stage', { x: 4, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.16)
          .to('.vr-stage', { x: 0, duration: 0.05 }, 0.34);
      } else if (verdictKind === 'notKiller' || verdictKind === 'masked') {
        tl.to('.vr-stage', { x: 3, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.16)
          .to('.vr-stage', { x: 0, duration: 0.05 }, 0.34);
      }

      tl.fromTo(
        '.vr-title',
        { y: 16, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.44, ease: 'power3.out' },
        0.22,
      )
        .fromTo(
          '.vr-rule',
          { scaleX: 0, opacity: 0 },
          { scaleX: 1, opacity: 1, duration: 0.42, ease: 'power2.out' },
          0.3,
        )
        .fromTo(
          '.vr-copy',
          { y: 8, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.34, ease: 'power2.out' },
          0.36,
        )
        .fromTo(
          '.tally-bar',
          { scaleX: 0 },
          { scaleX: 1, duration: 0.5, stagger: 0.07, ease: 'power3.out' },
          0.26,
        )
        .fromTo(
          '.tally-row',
          { y: 8, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.34, stagger: 0.06, ease: 'power2.out' },
          0.22,
        );
    },
    { scope: scopeRef, dependencies: [roundNumber, eliminatedId, verdictKind, tallyEntries.length] },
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

  const bgGradient =
    verdictKind === 'caught'
      ? 'radial-gradient(ellipse 90% 60% at 50% 24%, rgba(212, 59, 44, 0.28) 0%, rgba(234, 210, 167, 0.08) 42%, transparent 74%)'
      : verdictKind === 'none'
        ? 'radial-gradient(ellipse 85% 55% at 50% 24%, rgba(234, 210, 167, 0.14) 0%, transparent 70%)'
        : 'radial-gradient(ellipse 85% 55% at 50% 24%, rgba(219, 173, 87, 0.16) 0%, transparent 70%)';

  return (
    <div ref={scopeRef} className="relative flex h-full flex-col overflow-hidden bg-[#0a0908]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: bgGradient }}
      />
      <div
        aria-hidden="true"
        className="mafia-grain pointer-events-none absolute inset-0 opacity-[0.045]"
      />

      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={VOTE_RESOLUTION_MS / 1000}
        accent={verdictKind === 'caught' ? 'vermilion' : 'ochre'}
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold tracking-[0.16em] text-stone uppercase">
            Day {roundNumber}
          </span>
          <span className="rounded-full border border-hairline/90 bg-black/40 px-2.5 py-0.5 text-[11px] font-medium text-stone">
            Verdict
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onOpenRolePeek && (
            <button
              type="button"
              onClick={onOpenRolePeek}
              className="tactile-press inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline/90 bg-black/40 px-3 text-[12px] font-medium text-stone hover:border-edge hover:text-bone"
            >
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              My role
            </button>
          )}
          {me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-hairline/90 bg-black/40 text-stone hover:border-edge hover:text-bone"
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="ledger-scroll relative z-10 min-h-0 flex-1 overflow-y-auto px-4 pb-5 sm:px-5">
        {/* Theatrical Verdict Hero */}
        <section role="status" className="vr-stage relative flex flex-col items-center px-2 pt-5 pb-6 text-center">
          <div className="relative inline-flex items-center justify-center">
            {verdictKind === 'caught' && (
              <>
                <span
                  aria-hidden="true"
                  className="vr-ring pointer-events-none absolute h-12 w-36 rounded-full border border-ochre"
                  style={{ opacity: 0 }}
                />
                <div aria-hidden="true" className="pointer-events-none absolute flex items-center justify-center">
                  {VICTORY_SHARDS.map((shard, idx) => (
                    <span
                      key={idx}
                      className="vr-shard absolute h-1.5 w-2 rounded-[1px]"
                      style={{
                        backgroundColor: shard.color,
                        boxShadow: `0 0 8px ${shard.color}`,
                        opacity: 0,
                      }}
                    />
                  ))}
                </div>
              </>
            )}

            <div
              className={`vr-stamp relative inline-flex items-center gap-1.5 rounded-md border px-3.5 py-1 text-[11px] font-bold tracking-[0.2em] uppercase ${
                verdictKind === 'caught'
                  ? '-rotate-2 border-[#9e3f35] bg-[#2a110e] text-[#f3a095] shadow-[0_0_28px_-4px_rgba(212,59,44,0.65)]'
                  : verdictKind === 'none'
                    ? 'border-ochre/45 bg-[#211a0f] text-ochre'
                    : '-rotate-2 border-[#8c703b] bg-[#211a0e] text-[#ecc97c]'
              }`}
            >
              {verdictKind === 'caught' ? (
                <>
                  <Skull className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                  <span>Killer caught</span>
                </>
              ) : verdictKind === 'notKiller' ? (
                <>
                  <Gavel className="h-3.5 w-3.5" strokeWidth={2.1} aria-hidden="true" />
                  <span>Not a Killer</span>
                </>
              ) : verdictKind === 'masked' ? (
                <>
                  <Gavel className="h-3.5 w-3.5" strokeWidth={2.1} aria-hidden="true" />
                  <span>Voted out</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2.1} aria-hidden="true" />
                  <span>No elimination</span>
                </>
              )}
            </div>
          </div>

          <h1
            className={`vr-title mt-5 font-cinzel leading-[1.04] font-semibold tracking-[0.05em] [overflow-wrap:anywhere] drop-shadow-[0_10px_28px_rgba(0,0,0,0.8)] ${
              verdictKind === 'caught'
                ? 'name-shimmer text-[clamp(34px,11vw,48px)]'
                : verdictKind === 'none'
                  ? 'text-[clamp(28px,9vw,38px)] text-bone'
                  : 'text-[clamp(34px,11vw,46px)] text-bone'
            }`}
          >
            {eliminatedName ?? 'Nobody voted out'}
          </h1>

          <div
            aria-hidden="true"
            className={`vr-rule my-4 h-[1px] w-20 origin-center bg-gradient-to-r from-transparent to-transparent ${
              verdictKind === 'caught' ? 'via-[#b84b40]' : 'via-ochre/70'
            }`}
          />

          <p className="vr-copy max-w-[290px] text-[13px] leading-relaxed text-stone">
            {verdictKind === 'caught'
              ? 'Voted out by the city — they were a Killer.'
              : verdictKind === 'notKiller'
                ? 'The city missed. Exact role stays hidden.'
                : verdictKind === 'masked'
                  ? 'Voted out. Roles stay hidden until game over.'
                  : getNoEliminationReasonText(outcome?.noEliminationReason)}
          </p>
        </section>

        {/* Grouped Vote Tally */}
        {tallyEntries.length > 0 && (
          <section className="mt-1">
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
                Vote tally
              </h2>
              {!outcome?.voteBreakdown && (
                <span className="text-[11px] text-dim">Anonymous</span>
              )}
            </div>

            <div className="divide-y divide-hairline/60 overflow-hidden rounded-2xl border border-hairline/80 bg-surface/50">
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
                const share = maxVotes > 0 ? Math.max(0.08, count / maxVotes) : 0;

                return (
                  <div
                    key={id}
                    className="tally-row relative overflow-hidden px-4 py-3 text-[#d8d2c8]"
                  >
                    <div
                      aria-hidden="true"
                      className={`tally-bar pointer-events-none absolute inset-y-0 left-0 origin-left ${
                        isEliminated
                          ? 'bg-[#6e2822]/45'
                          : isWinningSkip
                            ? 'bg-ochre/20'
                            : 'bg-white/[0.05]'
                      }`}
                      style={{ width: `${Math.round(share * 100)}%` }}
                    />

                    <div className="relative z-10 flex items-center justify-between gap-2 text-[14.5px]">
                      <span className="flex min-w-0 items-center gap-2 font-medium">
                        <span className={`truncate ${isEliminated || isWinningSkip ? 'text-bone' : ''}`}>
                          {label}
                        </span>
                        {isEliminated && (
                          <span className="shrink-0 rounded-md border border-[#7a342e] bg-[#241311] px-1.5 py-0.5 text-[10px] font-semibold text-[#ef8d82] uppercase">
                            Out
                          </span>
                        )}
                        {isWinningSkip && (
                          <span className="shrink-0 rounded-md border border-ochre/40 bg-[#231c10] px-1.5 py-0.5 text-[10px] font-semibold text-ochre uppercase">
                            Skip won
                          </span>
                        )}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[13.5px] font-semibold tabular-nums ${
                          isEliminated
                            ? 'text-[#ef8d82]'
                            : isWinningSkip
                              ? 'text-ochre'
                              : 'text-stone'
                        }`}
                      >
                        {count} vote{count !== 1 ? 's' : ''}
                      </span>
                    </div>
                    {voterNames.length > 0 && (
                      <p className="relative z-10 mt-1 text-[12px] leading-snug text-stone">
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

      <footer className="safe-bottom relative z-10 shrink-0 border-t border-hairline/80 bg-[#0a0908] px-4 pt-3 sm:px-5">
        {error && (
          <p
            role="alert"
            className="mb-2.5 flex items-center gap-1.5 text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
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
            <p className="text-center font-mono text-[12px] tabular-nums text-dim">
              Continuing in {secondsLeft}s
            </p>
          </div>
        ) : (
          <div className="flex justify-center py-1">
            <span className="inline-flex rounded-full border border-hairline/90 bg-black/45 px-4 py-2 font-mono text-[12px] tabular-nums text-stone">
              Continuing in {secondsLeft}s
            </span>
          </div>
        )}
      </footer>
    </div>
  );
}
