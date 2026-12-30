import { useState } from 'react';
import { AlertCircle, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface DiscussionScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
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
    <div className="flex h-full flex-col bg-canvas">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={config.discussionSec}
        accent={isFinalStretch ? 'vermilion' : 'bone'}
      />

      <div className="flex items-center justify-between border-b border-hairline px-5 py-1.5">
        <span className="text-[13px] font-medium text-stone">
          Day {roundNumber} discussion
        </span>
        {me.isHost ? (
          <button
            type="button"
            onClick={onOpenHostMenu}
            className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-edge px-3 text-[12px] font-semibold text-bone"
          >
            <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Host
          </button>
        ) : (
          <div className="h-12" />
        )}
      </div>

      {nightOutcome && (
        <div className="border-b border-hairline bg-[#161513] px-5 py-2.5 text-[13px]">
          {nightOutcome.eliminatedPlayerName ? (
            <p className="text-[#d8d2c8]">
              <span className="text-stone">Last night: </span>
              <span className="font-medium text-bone">
                {nightOutcome.eliminatedPlayerName} was eliminated
              </span>
            </p>
          ) : (
            <p className="text-[#7dd3a2]">
              <span className="text-stone">Last night: </span>
              Nobody died
            </p>
          )}
        </div>
      )}

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-hairline px-5 py-7">
          <CountdownTimer
            secondsLeft={secondsLeft}
            size="xl"
            urgentThresholdSec={15}
            isPaused={isPaused}
          />
          <p className="mt-3 text-[15px] text-stone">
            {me.isAlive ? 'Talk face-to-face until voting begins.' : 'Watch silently until voting begins.'}
          </p>
          {!me.isAlive && (
            <p className="mt-1.5 text-[12px] text-ochre">
              You’re watching as a spectator.
            </p>
          )}
        </div>

        <section className="border-b border-hairline">
          <p className="border-b border-hairline px-5 py-2.5 text-[12px] font-medium text-stone">
            Alive ({alive.length})
          </p>
          <div className="grid grid-cols-2 divide-x divide-hairline">
            {alive.map((p, idx) => (
              <div
                key={p.id}
                className={`flex min-h-[46px] items-center justify-between gap-2 px-4 text-[14px] font-medium text-bone ${
                  idx < alive.length - 2 || (alive.length % 2 === 1 && idx < alive.length - 1)
                    ? 'border-b border-hairline'
                    : ''
                }`}
              >
                <span className="truncate">{p.displayName}</span>
                {p.id === me.id && (
                  <span className="shrink-0 text-[11px] text-ochre">You</span>
                )}
              </div>
            ))}
          </div>
        </section>

        {dead.length > 0 && (
          <section>
            <p className="border-b border-hairline px-5 py-2.5 text-[12px] font-medium text-dim">
              Eliminated ({dead.length})
            </p>
            <div className="divide-y divide-hairline">
              {dead.map((p) => (
                <div
                  key={p.id}
                  className="flex min-h-[44px] items-center justify-between px-5 text-[14px] text-dim"
                >
                  <span className="truncate line-through">{p.displayName}</span>
                  <span className="shrink-0 text-[12px]">
                    {config.gameMode === 'CLASSIC' && p.revealedRole === 'KILLER' ? 'Killer' : 'Hidden'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="safe-bottom border-t border-hairline bg-canvas px-5 pt-3">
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
            End discussion and start voting
          </Button>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center text-[14px] text-stone">
            Voting opens when the timer ends.
          </div>
        )}
      </div>
    </div>
  );
}
