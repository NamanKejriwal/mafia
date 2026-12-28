import { useState } from 'react';
import { AlertCircle, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, VOTE_RESOLUTION_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface VoteResultScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
}

function getNoEliminationReasonText(
  reason: ClientGameSnapshot['publicHistory'][number]['noEliminationReason'],
): string {
  switch (reason) {
    case 'SKIP':
      return 'Skip won or tied for the most votes.';
    case 'DOUBLE_TIE':
      return 'Vote tied again — nobody leaves today.';
    case 'NO_VOTES':
      return 'No votes were cast before time ran out.';
    default:
      return 'No elimination this round.';
  }
}

export function VoteResultScreen({ snapshot, onOpenHostMenu }: VoteResultScreenProps) {
  const { publicHistory, players, roundNumber, config, me, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);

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
  const revealText = (() => {
    if (!eliminatedName) return null;
    if (config.gameMode === 'ROLE_REVEAL' && outcome?.revealedRole) {
      return `Role: ${outcome.revealedRole.charAt(0)}${outcome.revealedRole.slice(1).toLowerCase()}`;
    }
    if (config.gameMode === 'KILLER_REVEAL' && outcome?.revealedIsKiller !== undefined) {
      return outcome.revealedIsKiller ? 'Team check: Killer' : 'Team check: Not a killer';
    }
    return 'Role hidden (Classic mode)';
  })();

  const playerNameById = new Map(players.map((p) => [p.id, p.displayName]));
  const tallyEntries = outcome?.voteTally
    ? Object.entries(outcome.voteTally).sort((a, b) => b[1] - a[1])
    : [];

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
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={VOTE_RESOLUTION_MS / 1000}
        accent={eliminatedName ? 'vermilion' : 'ochre'}
      />

      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-1.5">
        <span className="text-[13px] font-medium text-[#a19b91]">
          Day {roundNumber} · Vote result
        </span>
        {me.isHost ? (
          <button
            type="button"
            onClick={onOpenHostMenu}
            className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#33302b] px-3 text-[12px] font-semibold text-[#f2ede4]"
          >
            <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Host
          </button>
        ) : (
          <div className="h-12" />
        )}
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        <div className="animate-fade-up border-b border-[#282622] px-6 py-8">
          {eliminatedName ? (
            <>
              <h1 className="font-display text-[52px] leading-[0.94] tracking-[-0.02em] text-[#f2ede4]">
                {eliminatedName} was voted out.
              </h1>
              {revealText && (
                <p className="mt-4 text-[15px] font-medium text-[#c89b3c]">{revealText}</p>
              )}
            </>
          ) : (
            <>
              <h1 className="font-display text-[50px] leading-[0.96] tracking-[-0.02em] text-[#f2ede4]">
                Nobody was voted out.
              </h1>
              <p className="mt-4 text-[15px] font-medium text-[#c89b3c]">
                {getNoEliminationReasonText(outcome?.noEliminationReason)}
              </p>
            </>
          )}
        </div>

        {tallyEntries.length > 0 && (
          <section>
            <p className="border-b border-[#282622] px-5 py-2.5 text-[12px] font-medium text-[#a19b91]">
              Vote breakdown
            </p>
            <div className="divide-y divide-[#282622]">
              {tallyEntries.map(([id, count]) => {
                const isSkip = id === 'SKIP';
                const label = isSkip ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                const isEliminated = eliminatedId !== null && id === eliminatedId;
                const isWinningSkip =
                  eliminatedId === null && isSkip && outcome?.noEliminationReason === 'SKIP';

                return (
                  <div
                    key={id}
                    className={`flex min-h-[48px] items-center justify-between px-5 text-[15px] ${
                      isEliminated
                        ? 'bg-[#211513] text-[#f2ede4]'
                        : isWinningSkip
                          ? 'bg-[#1f1c14] text-[#f2ede4]'
                          : 'text-[#d8d2c8]'
                    }`}
                  >
                    <span className="truncate font-medium">
                      {label}
                      {isEliminated && (
                        <span className="ml-2 text-[12px] font-semibold text-[#ef8d82]">
                          Out
                        </span>
                      )}
                      {isWinningSkip && (
                        <span className="ml-2 text-[12px] font-semibold text-[#c89b3c]">
                          No elimination
                        </span>
                      )}
                    </span>
                    <span
                      className={`font-mono tabular-nums text-[15px] font-semibold ${
                        isEliminated
                          ? 'text-[#ef8d82]'
                          : isWinningSkip
                            ? 'text-[#c89b3c]'
                            : 'text-[#a19b91]'
                      }`}
                    >
                      {count} vote{count !== 1 ? 's' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <div className="safe-bottom border-t border-[#282622] bg-[#111110] px-5 pt-3">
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
            <p className="font-mono tabular-nums text-center text-[12px] text-[#a19b91]">
              Continuing in {secondsLeft}s
            </p>
          </div>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center">
            <span className="font-mono tabular-nums text-[13px] text-[#a19b91]">
              Continuing in {secondsLeft}s
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
