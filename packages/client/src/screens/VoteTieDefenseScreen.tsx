import { useState } from 'react';
import { AlertCircle, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, VOTE_TIE_DEFENSE_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownTimer, TimeBar, formatClock } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface VoteTieDefenseScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
}

export function VoteTieDefenseScreen({
  snapshot,
  onOpenHostMenu,
}: VoteTieDefenseScreenProps) {
  const { players, voteContext, roundNumber, me, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);

  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playerNameById = new Map(players.map((p) => [p.id, p.displayName]));
  const tallyEntries = voteContext?.revealedTally
    ? Object.entries(voteContext.revealedTally).sort((a, b) => b[1] - a[1])
    : [];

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
      ? 'Next: runoff between the tied players (Skip stays enabled).'
      : 'Next: full revote among all living players (Skip stays enabled).';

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
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={VOTE_TIE_DEFENSE_MS / 1000}
        accent="ochre"
      />

      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-1.5">
        <span className="text-[13px] font-medium text-[#a19b91]">
          Day {roundNumber} · Tie defense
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
        <div className="animate-fade-up border-b border-[#282622] px-6 py-7">
          <CountdownTimer
            secondsLeft={secondsLeft}
            size="xl"
            urgentThresholdSec={15}
            isPaused={isPaused}
          />
          <h1 className="font-display mt-4 text-[50px] leading-[0.94] tracking-[-0.02em] text-[#f2ede4]">
            Tie vote.
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[#e6c373]">
            {formatTiedNames(tiedNames)} can make a quick defense before the revote opens.
          </p>
          <p className="mt-2 text-[13px] text-[#a19b91]">{nextVoteLabel}</p>
        </div>

        {tallyEntries.length > 0 && (
          <section>
            <p className="border-b border-[#282622] px-5 py-2.5 text-[12px] font-medium text-[#a19b91]">
              Round 1 vote tally
            </p>
            <div className="divide-y divide-[#282622]">
              {tallyEntries.map(([id, count]) => {
                const isSkip = id === 'SKIP';
                const label = isSkip ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                const isTied = !isSkip && tiedIdSet.has(id);

                return (
                  <div
                    key={id}
                    className={`flex min-h-[48px] items-center justify-between px-5 text-[15px] ${
                      isTied ? 'bg-[#1f1c14] text-[#f2ede4]' : 'text-[#d8d2c8]'
                    }`}
                  >
                    <span className="truncate font-medium">
                      {label}
                      {isTied && (
                        <span className="ml-2 text-[12px] font-semibold text-[#c89b3c]">
                          Tied
                        </span>
                      )}
                    </span>
                    <span
                      className={`font-mono tabular-nums text-[15px] font-semibold ${
                        isTied ? 'text-[#c89b3c]' : 'text-[#a19b91]'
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
          <div className="space-y-2">
            <p className="text-center text-[12px] text-[#a19b91]">
              Open early only if everyone has put their point across.
            </p>
            <Button
              variant="ochre"
              loading={opening}
              onClick={() => {
                void handleOpenRevote();
              }}
            >
              Open revote now
            </Button>
            <p className="font-mono tabular-nums text-center text-[12px] text-[#a19b91]">
              Revote opens in {formatClock(secondsLeft)}
            </p>
          </div>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center">
            <span className="font-mono tabular-nums text-[13px] text-[#a19b91]">
              Revote opens in {formatClock(secondsLeft)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
