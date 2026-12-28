import { useState } from 'react';
import { AlertCircle, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot, type PublicPlayerDTO } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface DiscussionScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
}

function formatEliminatedReveal(
  player: PublicPlayerDTO,
  gameMode: ClientGameSnapshot['config']['gameMode'],
): string {
  if (gameMode === 'ROLE_REVEAL' && player.revealedRole) {
    return `${player.revealedRole.charAt(0)}${player.revealedRole.slice(1).toLowerCase()}`;
  }
  if (gameMode === 'KILLER_REVEAL' && player.revealedIsKiller !== undefined) {
    return player.revealedIsKiller ? 'Killer' : 'Not killer';
  }
  return 'Hidden';
}

export function DiscussionScreen({ snapshot, onOpenHostMenu }: DiscussionScreenProps) {
  const { roundNumber, players, publicHistory, config, me, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);

  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nightOutcome =
    [...publicHistory]
      .reverse()
      .find((entry) => entry.kind === 'NIGHT_OUTCOME' && entry.number === roundNumber) ?? null;

  const nightRevealLabel = (() => {
    if (!nightOutcome?.eliminatedPlayerName) return null;
    if (nightOutcome.revealedRole) {
      return `${nightOutcome.revealedRole.charAt(0)}${nightOutcome.revealedRole.slice(1).toLowerCase()}`;
    }
    if (nightOutcome.revealedIsKiller !== undefined) {
      return nightOutcome.revealedIsKiller ? 'Killer' : 'Not killer';
    }
    return null;
  })();

  const alive = players.filter((p) => p.isAlive);
  const dead = players.filter((p) => !p.isAlive);
  const isFinalStretch = secondsLeft <= 15;

  const handleEndDiscussion = async () => {
    if (ending) return;
    setError(null);
    setEnding(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.HOST_END_DISCUSSION, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setEnding(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={config.discussionSec}
        accent={isFinalStretch ? 'vermilion' : 'bone'}
      />

      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-1.5">
        <span className="text-[13px] font-medium text-[#a19b91]">
          Day {roundNumber} discussion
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

      {nightOutcome && (
        <div className="border-b border-[#282622] bg-[#161513] px-5 py-2.5 text-[13px]">
          {nightOutcome.eliminatedPlayerName ? (
            <p className="text-[#d8d2c8]">
              <span className="text-[#a19b91]">Last night: </span>
              <span className="font-medium text-[#f2ede4]">
                {nightOutcome.eliminatedPlayerName} was eliminated
              </span>
              {nightRevealLabel && (
                <span className="ml-1.5 text-[12px] font-medium text-[#c89b3c]">
                  ({nightRevealLabel})
                </span>
              )}
            </p>
          ) : (
            <p className="text-[#7dd3a2]">
              <span className="text-[#a19b91]">Last night: </span>
              Nobody died
            </p>
          )}
        </div>
      )}

      <div className="ledger-scroll flex-1 overflow-y-auto">
        <div className="border-b border-[#282622] px-5 py-7">
          <CountdownTimer
            secondsLeft={secondsLeft}
            size="xl"
            urgentThresholdSec={15}
            isPaused={isPaused}
          />
          <p className="mt-3 text-[15px] text-[#a19b91]">
            Talk face-to-face. Put phones down.
          </p>
          {!me.isAlive && (
            <p className="mt-1.5 text-[12px] text-[#c89b3c]">
              You are eliminated — watching as spectator.
            </p>
          )}
        </div>

        <section className="border-b border-[#282622]">
          <p className="border-b border-[#282622] px-5 py-2.5 text-[12px] font-medium text-[#a19b91]">
            Alive ({alive.length})
          </p>
          <div className="grid grid-cols-2 divide-x divide-[#282622]">
            {alive.map((p, idx) => (
              <div
                key={p.id}
                className={`flex min-h-[46px] items-center justify-between gap-2 px-4 text-[14px] font-medium text-[#f2ede4] ${
                  idx < alive.length - 2 || (alive.length % 2 === 1 && idx < alive.length - 1)
                    ? 'border-b border-[#282622]'
                    : ''
                }`}
              >
                <span className="truncate">{p.displayName}</span>
                {p.id === me.id && (
                  <span className="shrink-0 text-[11px] text-[#c89b3c]">You</span>
                )}
              </div>
            ))}
          </div>
        </section>

        {dead.length > 0 && (
          <section>
            <p className="border-b border-[#282622] px-5 py-2.5 text-[12px] font-medium text-[#6e6a62]">
              Eliminated ({dead.length})
            </p>
            <div className="divide-y divide-[#282622]">
              {dead.map((p) => (
                <div
                  key={p.id}
                  className="flex min-h-[44px] items-center justify-between px-5 text-[14px] text-[#6e6a62]"
                >
                  <span className="truncate line-through">{p.displayName}</span>
                  <span className="shrink-0 text-[12px]">
                    {formatEliminatedReveal(p, config.gameMode)}
                  </span>
                </div>
              ))}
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
          <Button
            variant="bone"
            loading={ending}
            onClick={() => {
              void handleEndDiscussion();
            }}
          >
            End discussion and vote
          </Button>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center text-[14px] text-[#a19b91]">
            Voting opens when the timer ends.
          </div>
        )}
      </div>
    </div>
  );
}
