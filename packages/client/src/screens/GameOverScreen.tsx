import { useState } from 'react';
import { AlertCircle, ArrowLeft, Settings2 } from 'lucide-react';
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
      ? 'City wins.'
      : gameOver.winner === 'MAFIA'
        ? 'Mafia wins.'
        : 'Game ended.';

  const accentText =
    gameOver.winner === 'CITY'
      ? 'text-[#3b8c5e]'
      : gameOver.winner === 'MAFIA'
        ? 'text-[#d43b2c]'
        : 'text-[#c89b3c]';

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
    <div className="flex h-full flex-col bg-[#111110]">
      <div className="flex items-center justify-between gap-2 border-b border-[#282622] px-4 py-1.5">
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
            className="tactile-press inline-flex min-h-[48px] shrink-0 cursor-pointer items-center gap-1 rounded-[8px] border border-[#33302b] px-2.5 text-[12px] font-semibold text-[#f2ede4] hover:bg-[#1a1917] disabled:opacity-45"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Leave
          </button>
          <span className="truncate text-[13px] font-medium text-[#a19b91]">Game over</span>
        </div>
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
        <div className="border-b border-[#282622] px-5 py-7">
          <h1
            className={`font-display text-[58px] leading-[0.92] tracking-[-0.02em] ${accentText}`}
          >
            {heading}
          </h1>
          {finalVictim && (
            <p className="mt-3 break-words text-[16px] text-[#d8d2c8]">
              {finalVictim} was killed last night.
            </p>
          )}
          <p className="mt-2.5 text-[14px] text-[#a19b91]">
            {formatDuration(gameOver.durationSec)} · {gameOver.totalNights} night
            {gameOver.totalNights !== 1 ? 's' : ''} played
          </p>
        </div>

        {/* Hairline Role Reveal Ledger */}
        <section className="border-b border-[#282622]">
          <p className="border-b border-[#282622] px-5 py-2.5 text-[12px] font-medium text-[#a19b91]">
            All roles
          </p>
          <div className="divide-y divide-[#282622]">
            {gameOver.players.map((p) => (
              <div
                key={p.id}
                className="grid min-h-[46px] grid-cols-[1fr_auto_auto] items-center gap-4 px-5 text-[14px]"
              >
                <span className="truncate font-medium text-[#f2ede4]">{p.displayName}</span>
                <span
                  className={`text-[12px] font-medium capitalize ${
                    p.role === 'KILLER' ? 'text-[#ef8d82]' : 'text-[#a19b91]'
                  }`}
                >
                  {p.role.toLowerCase()}
                </span>
                <span
                  className={`w-[72px] text-right text-[12px] ${
                    p.isAlive ? 'text-[#3b8c5e]' : 'text-[#6e6a62]'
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
          <section className="border-b border-[#282622] px-5 py-5">
            <p className="mb-3 text-[12px] font-medium text-[#a19b91]">Night outcomes</p>
            <div className="divide-y divide-[#282622]">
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
                    <p className="font-mono text-[11px] font-medium text-[#c89b3c]">
                      NIGHT {rec.nightNumber}
                    </p>
                    <p className="mt-0.5 text-[14px] font-medium text-[#f2ede4]">
                      {targetText} · {savedText}
                      {rec.wasSaved ? ' (blocked)' : ''}
                    </p>
                    {rec.policeInvestigations.map((inv, idx) => (
                      <p key={idx} className="mt-0.5 text-[12px] text-[#a19b91]">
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
            <p className="mb-3 text-[12px] font-medium text-[#a19b91]">Vote history</p>
            <div className="divide-y divide-[#282622]">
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
                    <p className="font-mono text-[11px] font-medium text-[#c89b3c]">
                      DAY {entry.number} · ROUND {entry.voteRound ?? 1}
                    </p>
                    <p className="mt-0.5 text-[14px] font-medium text-[#f2ede4]">
                      {entry.eliminatedPlayerName
                        ? `${entry.eliminatedPlayerName} voted out`
                        : 'Nobody eliminated'}
                    </p>
                    {tallyParts.length > 0 && (
                      <p className="mt-0.5 text-[12px] text-[#a19b91]">
                        {tallyParts.join(' · ')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <p className="px-5 pb-5 text-[12px] text-[#6e6a62]">
          Private Killer taps and signal chips are never saved or shown.
        </p>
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
            loading={restarting}
            onClick={() => {
              void handlePlayAgain();
            }}
          >
            Play again with same group
          </Button>
        ) : (
          <div className="space-y-2.5">
            <p className="text-center text-[12px] text-[#a19b91]">
              Waiting for host to start the next round.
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
