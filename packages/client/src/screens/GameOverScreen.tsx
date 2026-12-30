import { useState } from 'react';
import { AlertCircle, ArrowLeft, Drama, House, Settings2, Square } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface GameOverScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onLeaveRoom: () => Promise<void>;
}

function formatDuration(durationSec: number): string {
  const safe = Math.max(0, Math.floor(durationSec));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}

export function GameOverScreen({ snapshot, onOpenHostMenu, onLeaveRoom }: GameOverScreenProps) {
  const { me, gameOver } = snapshot;
  const [restarting, setRestarting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!gameOver) {
    return null;
  }

  const lastEvent = snapshot.publicHistory.at(-1);
  const finalVictim = gameOver.winner === 'MAFIA' && lastEvent?.kind === 'NIGHT_OUTCOME'
    ? lastEvent.eliminatedPlayerName : null;

  const heading =
    gameOver.winner === 'CITY'
      ? 'City wins'
      : gameOver.winner === 'MAFIA'
        ? 'Mafia wins'
        : 'The host ended the game';

  const ResultIcon = gameOver.winner === 'CITY' ? House : gameOver.winner === 'MAFIA' ? Drama : Square;
  const accentText =
    gameOver.winner === 'CITY'
      ? 'text-success-ink'
      : gameOver.winner === 'MAFIA'
        ? 'text-danger-ink'
        : 'text-ochre';

  const playerNameById = new Map<string, string>(
    gameOver.players.map((p) => [p.id, p.displayName]),
  );

  const handlePlayAgain = async () => {
    if (restarting) return;
    setError(null);
    setRestarting(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_PLAY_AGAIN, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setRestarting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            disabled={leaving}
            aria-label="Leave room"
            onClick={() => {
              if (leaving) return;
              setLeaving(true);
              void onLeaveRoom().finally(() => setLeaving(false));
            }}
            className="tactile-press inline-flex min-h-[48px] shrink-0 cursor-pointer items-center gap-1 rounded-panel border border-edge px-2.5 text-[12px] font-semibold text-bone hover:bg-surface disabled:opacity-45"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Leave
          </button>
          <span className="truncate text-[13px] font-medium text-stone">Game over</span>
        </div>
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

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-hairline px-5 py-7 text-center">
          <ResultIcon className={`mx-auto mb-4 size-12 ${accentText}`} strokeWidth={1.25} aria-hidden="true" />
          <h1
            className={`font-display text-[clamp(38px,11vw,54px)] leading-none tracking-[-0.02em] ${accentText}`}
          >
            {heading}
          </h1>
          {gameOver.winner !== 'CITY' && gameOver.winner !== 'MAFIA' && (
            <p className="mt-3 text-sm text-stone">No winner was declared.</p>
          )}
          {finalVictim && (
            <p className="mt-3 break-words text-[16px] text-[#d8d2c8]">
              {finalVictim} was killed last night.
            </p>
          )}
          <p className="mt-2.5 text-[14px] text-stone">
            {formatDuration(gameOver.durationSec)} · {gameOver.totalNights} night
            {gameOver.totalNights !== 1 ? 's' : ''} played
          </p>
        </div>

        {/* Hairline Role Reveal Ledger */}
        <section className="border-b border-hairline">
          <p className="border-b border-hairline px-5 py-2.5 text-[12px] font-medium text-stone">
            All roles
          </p>
          <div className="divide-y divide-hairline">
            {gameOver.players.map((p) => (
              <div
                key={p.id}
                className="grid min-h-[46px] grid-cols-[1fr_auto_auto] items-center gap-2.5 px-4 text-[14px] sm:gap-4 sm:px-5"
              >
                <span className="truncate font-medium text-bone">{p.displayName}</span>
                <span
                  className={`text-[12px] font-medium capitalize ${
                    p.role === 'KILLER' ? 'text-[#ef8d82]' : 'text-stone'
                  }`}
                >
                  {p.role.toLowerCase()}
                </span>
                <span
                  className={`min-w-[56px] text-right text-[12px] sm:w-[72px] ${
                    p.isAlive ? 'text-success-ink' : 'text-dim'
                  }`}
                >
                  {p.isAlive
                    ? 'Alive'
                    : p.eliminatedAtPhase && p.eliminatedAtNight !== null
                      ? `${p.eliminatedAtPhase === 'NIGHT' ? 'Night' : 'Day'} ${p.eliminatedAtNight}`
                      : 'Out'}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Night Timeline (strictly zero Killer taps or signal chips) */}
        {gameOver.nightRecords.length > 0 && (
          <section className="border-b border-hairline px-5 py-5">
            <p className="mb-3 text-[12px] font-medium text-stone">Night outcomes</p>
            <div className="divide-y divide-hairline">
              {gameOver.nightRecords.map((rec) => {
                const targetText = rec.killerTargetName
                  ? `Target: ${rec.killerTargetName}`
                  : 'No target selected';
                const savedText =
                  rec.savedTargetNames.length > 0
                    ? `Saved: ${rec.savedTargetNames.join(', ')}`
                    : 'No Doctor save';
                return (
                  <div key={rec.nightNumber} className="py-3 first:pt-0 last:pb-0">
                    <p className="font-mono text-[11px] font-medium text-ochre">
                      NIGHT {rec.nightNumber}
                    </p>
                    <p className="mt-0.5 text-[14px] font-medium text-bone">
                      {targetText} · {savedText}
                      {rec.wasSaved ? ' (blocked)' : ''}
                    </p>
                    {rec.policeInvestigations.map((inv, idx) => (
                      <p key={idx} className="mt-0.5 text-[12px] text-stone">
                        {inv.policeName} checked {inv.targetName}:{' '}
                        <span className={inv.isKiller ? 'text-[#ef8d82]' : 'text-[#7dd3a2]'}>
                          {inv.isKiller ? 'Killer' : 'Not a killer'}
                        </span>
                      </p>
                    ))}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Aggregate Vote History */}
        {gameOver.voteHistory.length > 0 && (
          <section className="px-5 py-5">
            <p className="mb-3 text-[12px] font-medium text-stone">Vote history</p>
            <div className="divide-y divide-hairline">
              {gameOver.voteHistory.map((entry, idx) => {
                const tallyParts = entry.voteTally
                  ? Object.entries(entry.voteTally)
                      .sort((a, b) => b[1] - a[1])
                      .map(([id, count]) => {
                        const label = id === 'SKIP' ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                        return `${label}: ${count}`;
                      })
                  : [];
                return (
                  <div key={`${entry.number}-${entry.voteRound ?? idx}`} className="py-3 first:pt-0">
                    <p className="font-mono text-[11px] font-medium text-ochre">
                      DAY {entry.number} · ROUND {entry.voteRound ?? 1}
                    </p>
                    <p className="mt-0.5 text-[14px] font-medium text-bone">
                      {entry.eliminatedPlayerName
                        ? `${entry.eliminatedPlayerName} voted out`
                        : 'Nobody eliminated'}
                    </p>
                    {tallyParts.length > 0 && (
                      <p className="mt-0.5 text-[12px] text-stone">
                        {tallyParts.join(' · ')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <p className="px-5 pb-5 text-[12px] text-dim">
          Private Killer taps and signal chips are never saved or shown.
        </p>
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
          <Button
            variant="bone"
            loading={restarting}
            onClick={() => {
              void handlePlayAgain();
            }}
          >
            Play again
          </Button>
        ) : (
          <div className="space-y-2.5">
            <p className="text-center text-[12px] text-stone">
              Waiting for the host to start a new game.
            </p>
            <Button
              variant="outline"
              loading={leaving}
              onClick={() => {
                if (leaving) return;
                setLeaving(true);
                void onLeaveRoom().finally(() => setLeaving(false));
              }}
            >
              Leave room
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
