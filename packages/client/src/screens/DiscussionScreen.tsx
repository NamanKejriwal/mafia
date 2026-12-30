import { useState } from 'react';
import { AlertCircle, EyeOff, Settings2, Skull, Sunrise } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface DiscussionScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

export function DiscussionScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: DiscussionScreenProps) {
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
        accent={isFinalStretch ? 'vermilion' : 'ochre'}
      />

      <div className="flex items-center justify-between gap-2 border-b border-hairline px-5 py-1.5">
        <span className="truncate text-[13px] font-semibold tracking-[0.04em] text-stone uppercase">
          Day {roundNumber}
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
        {/* Centerpiece Radial Countdown Dial — zero filler text */}
        <section className="flex flex-col items-center justify-center border-b border-hairline px-4 py-4 sm:px-5 sm:py-6">
          {nightOutcome && (
            <div
              className={`mb-5 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12px] font-semibold ${
                nightOutcome.eliminatedPlayerName
                  ? 'border-[#5c2520] bg-[#1f110f] text-[#ef9d93]'
                  : 'border-[#335a45] bg-[#121f18] text-[#8ad4aa]'
              }`}
            >
              {nightOutcome.eliminatedPlayerName ? (
                <>
                  <Skull className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>{nightOutcome.eliminatedPlayerName} killed</span>
                </>
              ) : (
                <>
                  <Sunrise className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>Nobody died</span>
                </>
              )}
            </div>
          )}

          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={config.discussionSec}
            phaseLabel={`Day ${roundNumber}`}
            isPaused={isPaused}
          />
        </section>

        <section className="border-b border-hairline">
          <p className="border-b border-hairline px-5 py-2 text-[11px] font-semibold tracking-[0.1em] text-stone uppercase">
            Alive · {alive.length}
          </p>
          <div className="grid grid-cols-2 divide-x divide-hairline">
            {alive.map((p, idx) => (
              <div
                key={p.id}
                className={`flex min-h-[44px] items-center justify-between gap-2 px-3 text-[14px] font-medium text-bone sm:px-4 ${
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
            <p className="border-b border-hairline px-5 py-2 text-[11px] font-semibold tracking-[0.1em] text-dim uppercase">
              Out · {dead.length}
            </p>
            <div className="divide-y divide-hairline">
              {dead.map((p) => {
                const entry = publicHistory.find((h) => h.eliminatedPlayerId === p.id);
                let label = 'Hidden';
                let labelTone = '';
                if (entry?.kind === 'NIGHT_OUTCOME') {
                  label = 'Killed at night';
                } else if (config.gameMode === 'CLASSIC') {
                  if (p.revealedRole === 'KILLER' || entry?.revealedRole === 'KILLER') {
                    label = 'Killer';
                    labelTone = 'text-[#ef8d82] font-semibold';
                  } else if (entry?.kind === 'DAY_VOTE') {
                    label = 'Not a Killer';
                    labelTone = 'text-stone';
                  }
                }
                return (
                  <div
                    key={p.id}
                    className="flex min-h-[42px] items-center justify-between gap-2 px-4 text-[14px] text-dim sm:px-5"
                  >
                    <span className="truncate line-through">{p.displayName}</span>
                    <span className={`shrink-0 text-[12px] ${labelTone}`}>{label}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {me.isHost && (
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
          <Button
            variant="bone"
            loading={ending}
            onClick={() => {
              void handleEndDiscussion();
            }}
          >
            Start voting
          </Button>
        </div>
      )}
    </div>
  );
}
