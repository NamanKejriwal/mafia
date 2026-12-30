import { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, EyeOff, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, VOTE_TIE_DEFENSE_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface VoteTieDefenseScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

export function VoteTieDefenseScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: VoteTieDefenseScreenProps) {
  const { players, voteContext, roundNumber, me, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const scopeRef = useRef<HTMLDivElement>(null);

  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playerNameById = new Map(players.map((p) => [p.id, p.displayName]));
  const tallyEntries = voteContext?.revealedTally
    ? Object.entries(voteContext.revealedTally).sort((a, b) => b[1] - a[1])
    : [];
  const maxVotes = tallyEntries[0]?.[1] ?? 1;

  useGSAP(
    () => {
      if (
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ) {
        return;
      }
      gsap.fromTo(
        '.tally-bar',
        { scaleX: 0 },
        { scaleX: 1, duration: 0.52, stagger: 0.07, ease: 'power3.out', delay: 0.14 },
      );
      gsap.fromTo(
        '.tally-row',
        { y: 8, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.34, stagger: 0.06, ease: 'power2.out', delay: 0.1 },
      );
    },
    { scope: scopeRef, dependencies: [roundNumber, tallyEntries.length] },
  );

  const tiedIds = (() => {
    if (voteContext?.tiedPlayerIds && voteContext.tiedPlayerIds.length > 0) {
      return voteContext.tiedPlayerIds;
    }
    if (tallyEntries.length === 0) return [];
    const maxCount = tallyEntries[0]![1];
    return tallyEntries
      .filter(([id, count]) => id !== 'SKIP' && count === maxCount)
      .map(([id]) => id);
  })();
  const tiedIdSet = new Set(tiedIds);
  const tiedNames = tiedIds.map((id) => playerNameById.get(id) ?? 'Unknown');

  const formatTiedNames = (names: string[]): string => {
    if (names.length === 0) return 'Tied players';
    if (names.length === 1) return names[0]!;
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
  };

  const handleOpenRevote = async () => {
    if (opening) return;
    setError(null);
    setOpening(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setOpening(false);
    }
  };

  return (
    <div ref={scopeRef} className="relative flex h-full flex-col overflow-hidden bg-[#0c0b0a]">
      {/* Warm amber courtroom glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[360px]"
        style={{
          background:
            'radial-gradient(ellipse 85% 68% at 50% 34%, rgba(234, 200, 138, 0.16) 0%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="mafia-grain pointer-events-none absolute inset-0 opacity-[0.04]"
      />

      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={VOTE_TIE_DEFENSE_MS / 1000}
        accent="ochre"
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-5 py-3">
        <span className="text-[12px] font-semibold tracking-[0.16em] text-stone uppercase">
          Day {roundNumber}
        </span>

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
        {/* Theatrical Tie Stage */}
        <section className="flex flex-col items-center pt-1 pb-6 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={VOTE_TIE_DEFENSE_MS / 1000}
            phaseLabel="Tie defense"
            isPaused={isPaused}
          />

          <h1 className="mt-3 font-cinzel text-[clamp(30px,9.5vw,38px)] leading-none font-semibold tracking-[0.05em] text-bone">
            Tie vote
          </h1>
          <p className="mt-2.5 text-[14.5px] leading-snug text-stone">
            <span className="font-semibold text-ochre">{formatTiedNames(tiedNames)}</span> defend
            before the revote
          </p>
        </section>

        {/* Grouped Round 1 Vote Tally */}
        {tallyEntries.length > 0 && (
          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
                Round 1 tally
              </h2>
              {!voteContext?.revealedBreakdown && (
                <span className="text-[11px] text-dim">Anonymous</span>
              )}
            </div>

            <div className="divide-y divide-hairline/60 overflow-hidden rounded-2xl border border-hairline/80 bg-surface/50">
              {tallyEntries.map(([id, count]) => {
                const isSkip = id === 'SKIP';
                const label = isSkip ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                const isTied = !isSkip && tiedIdSet.has(id);
                const voterIds = voteContext?.revealedBreakdown?.[id] ?? [];
                const voterNames = voterIds
                  .map((vId) => playerNameById.get(vId) ?? 'Unknown')
                  .join(', ');
                const share = maxVotes > 0 ? Math.max(0.08, count / maxVotes) : 0;

                return (
                  <div
                    key={id}
                    className={`tally-row relative overflow-hidden border-l-[3px] px-4 py-3.5 ${
                      isTied
                        ? 'border-l-ochre text-bone'
                        : 'border-l-transparent text-stone opacity-70'
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className={`tally-bar pointer-events-none absolute inset-y-0 left-0 origin-left ${
                        isTied
                          ? 'bg-gradient-to-r from-ochre/24 via-ochre/14 to-ochre/[0.04]'
                          : 'bg-white/[0.04]'
                      }`}
                      style={{ width: `${Math.round(share * 100)}%` }}
                    />
                    <div className="relative z-10 flex items-center justify-between gap-2 text-[15px]">
                      <span
                        className={`truncate ${
                          isTied ? 'font-semibold text-bone' : 'font-medium text-stone'
                        }`}
                      >
                        {label}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[13.5px] font-semibold tabular-nums ${
                          isTied ? 'text-ochre' : 'text-stone'
                        }`}
                      >
                        {count} vote{count !== 1 ? 's' : ''}
                      </span>
                    </div>
                    {voterNames.length > 0 && (
                      <p
                        className={`relative z-10 mt-1 text-[12.5px] leading-snug ${
                          isTied ? 'text-stone' : 'text-dim'
                        }`}
                      >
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

      <footer className="safe-bottom relative z-10 shrink-0 border-t border-hairline/80 bg-[#0c0b0a] px-4 pt-3 sm:px-5">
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
          <Button
            variant="ochre"
            loading={opening}
            onClick={() => {
              void handleOpenRevote();
            }}
          >
            Start revote
          </Button>
        ) : (
          <p className="py-2 text-center text-[13px] text-stone">
            Revote opens automatically
          </p>
        )}
      </footer>
    </div>
  );
}
