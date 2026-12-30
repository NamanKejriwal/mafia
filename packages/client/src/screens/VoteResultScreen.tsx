import { EliminationResult } from './EliminationResult.js';
import { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, EyeOff, Settings2 } from 'lucide-react';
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

function getNoEliminationReasonText(
  reason: ClientGameSnapshot['publicHistory'][number]['noEliminationReason'],
): string {
  switch (reason) {
    case 'SKIP':
      return 'Skip won or tied for the most votes.';
    case 'DOUBLE_TIE':
      return 'The revote also tied.';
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

  // Snappy staggered horizontal vote-share bar reveal (< 700ms total)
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
        { scaleX: 1, duration: 0.5, stagger: 0.07, ease: 'power3.out', delay: 0.2 },
      );
      gsap.fromTo(
        '.tally-row',
        { y: 8, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.36, stagger: 0.06, ease: 'power2.out', delay: 0.16 },
      );
    },
    { scope: scopeRef, dependencies: [roundNumber, eliminatedId, tallyEntries.length] },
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

  return (
    <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={VOTE_RESOLUTION_MS / 1000}
        accent={eliminatedName ? 'vermilion' : 'ochre'}
      />

      <div className="flex items-center justify-between gap-2 border-b border-hairline px-5 py-1.5">
        <span className="truncate text-[13px] font-medium text-stone">
          Day {roundNumber} · Vote result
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
        <div className="border-b border-hairline px-4 py-6 sm:px-6 sm:py-7">
          {eliminatedName && outcome ? (
            <EliminationResult outcome={outcome} mode={config.gameMode} />
          ) : (
            <>
              <h1 className="font-display text-[clamp(32px,10.5vw,50px)] leading-[0.96] tracking-[-0.02em] text-bone">
                Nobody was voted out
              </h1>
              <p className="mt-4 text-[15px] font-medium text-ochre">
                {getNoEliminationReasonText(outcome?.noEliminationReason)}
              </p>
            </>
          )}
        </div>

        {tallyEntries.length > 0 && (
          <section>
            <div className="flex items-center justify-between border-b border-hairline px-5 py-2.5 text-[12px] font-medium text-stone">
              <span>Vote tally</span>
              {!outcome?.voteBreakdown && (
                <span className="text-dim">Anonymous vote</span>
              )}
            </div>
            <div className="divide-y divide-hairline">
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
                    className="tally-row relative overflow-hidden px-5 py-3 text-[#d8d2c8]"
                  >
                    {/* Animated horizontal vote-share bar */}
                    <div
                      aria-hidden="true"
                      className={`tally-bar pointer-events-none absolute inset-y-0 left-0 origin-left ${
                        isEliminated
                          ? 'bg-[#6e2822]/45'
                          : isWinningSkip
                            ? 'bg-ochre/20'
                            : 'bg-white/[0.06]'
                      }`}
                      style={{ width: `${Math.round(share * 100)}%` }}
                    />

                    <div className="relative z-10 flex items-center justify-between gap-2 text-[15px]">
                      <span className={`truncate font-medium ${isEliminated || isWinningSkip ? 'text-bone' : ''}`}>
                        {label}
                        {isEliminated && (
                          <span className="ml-2 text-[12px] font-semibold text-[#ef8d82]">
                            Out
                          </span>
                        )}
                        {isWinningSkip && (
                          <span className="ml-2 text-[12px] font-semibold text-ochre">
                            No elimination
                          </span>
                        )}
                      </span>
                      <span
                        className={`font-mono tabular-nums shrink-0 text-[15px] font-semibold ${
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
          <div className="space-y-2.5">
            <Button
              variant="bone"
              loading={continuing}
              onClick={() => {
                void handleContinue();
              }}
            >
              Continue
            </Button>
            <p className="font-mono tabular-nums text-center text-[12px] text-stone">
              Continuing in {secondsLeft}s
            </p>
          </div>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center">
            <span className="font-mono tabular-nums text-[13px] text-stone">
              Continuing in {secondsLeft}s
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
