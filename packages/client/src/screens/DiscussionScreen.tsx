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
    <div className="relative flex h-full flex-col overflow-hidden bg-canvas">
      {/* Subtle ambient dial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[340px] transition-opacity duration-500"
        style={{
          background: isFinalStretch
            ? 'radial-gradient(ellipse 80% 70% at 50% 32%, rgba(184, 75, 64, 0.2) 0%, transparent 72%)'
            : 'radial-gradient(ellipse 80% 70% at 50% 32%, rgba(234, 210, 167, 0.11) 0%, transparent 72%)',
        }}
      />

      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={config.discussionSec}
        accent={isFinalStretch ? 'vermilion' : 'ochre'}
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
              className="tactile-press inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline/90 bg-surface/70 px-3 text-[12px] font-medium text-stone hover:border-edge hover:text-bone"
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
              className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-hairline/90 bg-surface/70 text-stone hover:border-edge hover:text-bone"
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="ledger-scroll relative z-10 min-h-0 flex-1 overflow-y-auto px-4 pb-5 sm:px-5">
        {/* Centerpiece Radial Countdown Dial */}
        <section className="flex flex-col items-center justify-center pt-1 pb-6">
          {nightOutcome && (
            <div
              className={`mb-4 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-medium ${
                nightOutcome.eliminatedPlayerName
                  ? 'border-[#5c2520] bg-[#1e100e]/90 text-[#ef9d93]'
                  : 'border-[#335a45] bg-[#111e17]/90 text-[#8ad4aa]'
              }`}
            >
              {nightOutcome.eliminatedPlayerName ? (
                <>
                  <Skull className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>{nightOutcome.eliminatedPlayerName} killed last night</span>
                </>
              ) : (
                <>
                  <Sunrise className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>No one died last night</span>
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

        {/* Alive Player Cards */}
        <section className="pb-5">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
              Alive
            </h2>
            <span className="font-mono text-[11px] font-medium tabular-nums text-stone">
              {alive.length}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {alive.map((p) => {
              const isMe = p.id === me.id;
              return (
                <div
                  key={p.id}
                  className={`flex min-h-[50px] min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2 ${
                    isMe
                      ? 'border-ochre/35 bg-[#1b1812]'
                      : 'border-hairline/80 bg-surface/55'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-semibold ${
                      isMe
                        ? 'border-ochre/50 bg-ochre/12 text-ochre'
                        : 'border-edge bg-canvas text-stone'
                    }`}
                  >
                    {getInitial(p.displayName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] leading-tight font-medium text-bone">
                      {p.displayName}
                    </span>
                    {(isMe || (p.isConnected && p.isAway)) && (
                      <div className="mt-0.5 flex items-center gap-1.5">
                        {isMe && (
                          <span className="text-[10.5px] font-medium text-ochre">You</span>
                        )}
                        {p.isConnected && p.isAway && (
                          <span className="text-[10.5px] font-medium text-[#d4a56a]">Away</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Eliminated Players */}
        {dead.length > 0 && (
          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
                Eliminated
              </h2>
              <span className="font-mono text-[11px] font-medium tabular-nums text-dim">
                {dead.length}
              </span>
            </div>

            <div className="divide-y divide-hairline/50 overflow-hidden rounded-2xl border border-hairline/60 bg-surface/30">
              {dead.map((p) => {
                const entry = publicHistory.find((h) => h.eliminatedPlayerId === p.id);
                let label = 'Hidden';
                let labelTone = 'text-dim';
                if (entry?.kind === 'NIGHT_OUTCOME') {
                  label = 'Killed at night';
                  labelTone = 'text-[#d48b83]';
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
                    className="flex min-h-[44px] items-center justify-between gap-3 px-3.5 py-2 text-[13.5px]"
                  >
                    <span className="truncate text-dim line-through">{p.displayName}</span>
                    <span className={`shrink-0 text-[12px] ${labelTone}`}>{label}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {me.isHost && (
        <footer className="safe-bottom relative z-10 shrink-0 border-t border-hairline/80 bg-canvas px-5 pt-3">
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
        </footer>
      )}
    </div>
  );
}
