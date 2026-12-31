import { useState } from 'react';
import { AlertCircle, EyeOff, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface DiscussionScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

function getInitial(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : '?';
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
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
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
        <h1 className="sr-only">Day {roundNumber} discussion</h1>
        <section className="flex flex-col items-center pt-2 pb-4 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={config.discussionSec}
            phaseLabel="Discussion"
            urgentLabel="Final seconds"
            isPaused={isPaused}
          />

          {nightOutcome && (
            <p
              className={`mt-4 break-words text-[13px] font-medium ${
                nightOutcome.eliminatedPlayerName ? 'text-danger-ink' : 'text-stone'
              }`}
            >
              {nightOutcome.eliminatedPlayerName
                ? `${nightOutcome.eliminatedPlayerName} was killed last night.`
                : 'No one died last night.'}
            </p>
          )}
        </section>

        {/* Spacious single-column alive list so 20-char names never clip */}
        <section className="mt-6">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
              Alive
            </h2>
            <span className="font-mono tabular-nums text-[12px] font-medium text-stone">
              {alive.length}
            </span>
          </div>

          <ul className="divide-y divide-hairline overflow-hidden rounded-[16px] border border-hairline bg-surface">
            {alive.map((p) => {
              const isMe = p.id === me.id;
              return (
                <li
                  key={p.id}
                  className="flex min-h-[52px] items-center justify-between gap-3 px-4 py-2"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold ${
                        isMe
                          ? 'border-ochre-border bg-ochre-surface text-ochre'
                          : 'border-edge bg-canvas text-stone'
                      }`}
                    >
                      {getInitial(p.displayName)}
                    </span>
                    <span className="min-w-0 break-words text-[15px] leading-snug font-medium text-bone">
                      {p.displayName}
                      {isMe && <span className="ml-2 text-[12px] font-normal text-ochre">(you)</span>}
                    </span>
                  </div>
                  {p.isConnected && p.isAway && (
                    <span className="shrink-0 text-[12px] font-medium text-ochre">Away</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {dead.length > 0 && (
          <section className="mt-6">
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
                Eliminated
              </h2>
              <span className="font-mono tabular-nums text-[12px] font-medium text-dim">
                {dead.length}
              </span>
            </div>

            <ul className="divide-y divide-hairline">
              {dead.map((p) => {
                const entry = publicHistory.find((h) => h.eliminatedPlayerId === p.id);
                let label = 'Hidden';
                let labelTone = 'text-dim';
                if (entry?.kind === 'NIGHT_OUTCOME') {
                  label = 'Killed at night';
                  labelTone = 'text-danger-ink';
                } else if (config.gameMode === 'CLASSIC') {
                  if (p.revealedRole === 'KILLER' || entry?.revealedRole === 'KILLER') {
                    label = 'Killer';
                    labelTone = 'text-danger-ink font-semibold';
                  } else if (entry?.kind === 'DAY_VOTE') {
                    label = 'Not a Killer';
                    labelTone = 'text-stone';
                  }
                }
                return (
                  <li
                    key={p.id}
                    className="flex min-h-[44px] items-start justify-between gap-3 px-1 py-2 text-[14px]"
                  >
                    <span className="min-w-0 break-words text-dim line-through">{p.displayName}</span>
                    <span className={`shrink-0 text-[12px] ${labelTone}`}>{label}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      {me.isHost && (
        <footer className="safe-bottom shrink-0 border-t border-hairline bg-canvas px-4 pt-3">
          {error && (
            <p
              role="alert"
              className="animate-shake-x mb-2 flex items-center gap-2 text-[13px] font-medium text-danger-ink"
            >
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="min-w-0 break-words">{error}</span>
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
        </footer>
      )}
    </div>
  );
}
