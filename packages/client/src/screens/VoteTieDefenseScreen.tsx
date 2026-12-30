import { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, EyeOff, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, VOTE_TIE_DEFENSE_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar, formatClock } from '../components/CountdownTimer.js';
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
        { scaleX: 1, duration: 0.48, stagger: 0.07, ease: 'power3.out', delay: 0.12 },
      );
      gsap.fromTo(
        '.tally-row',
        { y: 8, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.34, stagger: 0.06, ease: 'power2.out', delay: 0.08 },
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

  const nextVoteLabel =
    voteContext?.mode === 'RUNOFF'
      ? 'Next: vote for a tied player or skip.'
      : 'Next: vote for any living player or skip.';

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
    <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={VOTE_TIE_DEFENSE_MS / 1000}
        accent="ochre"
      />
      <div className="flex items-center justify-between gap-2 border-b border-hairline px-5 py-1.5">
        <span className="truncate text-[13px] font-medium text-stone">
          Day {roundNumber} · Tie defense
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenRolePeek && (
            <button
              type="button"
              onClick={onOpenRolePeek}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-edge px-2.5 text-[12px] font-semibold text-stone hover:text-bone"
            >
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              My role
            </button>
          )}
          {me.isHost ? (
            <button
              type="button"
              onClick={onOpenHostMenu}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-edge px-3 text-[12px] font-semibold text-bone"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Host
            </button>
          ) : !onOpenRolePeek ? (
            <div className="h-12" />
          ) : null}
        </div>
      </div>

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto">
        <section className="flex shrink-0 justify-center border-b border-hairline px-4 pb-4 pt-2">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={VOTE_TIE_DEFENSE_MS / 1000}
            phaseLabel={`Day ${roundNumber}`}
            isPaused={isPaused}
          />
        </section>
        <div className="animate-fade-up border-b border-hairline px-4 pb-5 pt-4 sm:px-6">
          <h1 className="font-display text-[clamp(32px,9.75vw,38px)] leading-[0.94] tracking-[-0.02em] text-bone">
            Tie vote
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[#e6c373]">
            {formatTiedNames(tiedNames)} can make a quick defense before the revote opens.
          </p>
          <p className="mt-2 text-[13px] text-stone">{nextVoteLabel}</p>
        </div>

        {tallyEntries.length > 0 && (
          <section>
            <div className="flex items-center justify-between border-b border-hairline px-5 py-2.5 text-[12px] font-medium text-stone">
              <span>Round 1 vote tally</span>
              {!voteContext?.revealedBreakdown && (
                <span className="text-dim">Anonymous vote</span>
              )}
            </div>
            <div className="divide-y divide-hairline">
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
                    className="tally-row relative overflow-hidden px-5 py-3 text-[#d8d2c8]"
                  >
                    <div
                      aria-hidden="true"
                      className={`tally-bar pointer-events-none absolute inset-y-0 left-0 origin-left ${
                        isTied ? 'bg-ochre/20' : 'bg-white/[0.06]'
                      }`}
                      style={{ width: `${Math.round(share * 100)}%` }}
                    />
                    <div className="relative z-10 flex items-center justify-between gap-2 text-[15px]">
                      <span className={`truncate font-medium ${isTied ? 'text-bone' : ''}`}>
                        {label}
                        {isTied && (
                          <span className="ml-2 text-[12px] font-semibold text-ochre">
                            Tied
                          </span>
                        )}
                      </span>
                      <span
                        className={`font-mono tabular-nums shrink-0 text-[15px] font-semibold ${
                          isTied ? 'text-ochre' : 'text-stone'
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

      <div className="safe-bottom border-t border-hairline bg-canvas px-4 pt-3 sm:px-5">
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
              variant="ochre"
              loading={opening}
              onClick={() => {
                void handleOpenRevote();
              }}
            >
              Start revote
            </Button>
            <p className="font-mono tabular-nums text-center text-[12px] text-stone">
              Revote opens in {formatClock(secondsLeft)}
            </p>
          </div>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center">
            <span className="font-mono tabular-nums text-[13px] text-stone">
              Revote opens in {formatClock(secondsLeft)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
