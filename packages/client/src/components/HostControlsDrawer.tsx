import { useEffect, useState } from 'react';
import { AlertCircle, Bell, BellOff, Volume2, X } from 'lucide-react';
import { CLIENT_EVENTS, type GamePhase, type PublicPlayerDTO } from '@mafia/shared';
import { audioController } from '../audio/audioController.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

export interface HostControlsDrawerProps {
  open: boolean;
  onClose: () => void;
  phase: GamePhase;
  isPaused: boolean;
  players: readonly PublicPlayerDTO[];
  hostPlayerId: string;
}

/**
 * Compact bottom sheet strictly for the Playing Host.
 * Zero secret role, target, save, investigation, or vote props permitted.
 */
export function HostControlsDrawer({
  open,
  onClose,
  phase,
  isPaused,
  players,
  hostPlayerId,
}: HostControlsDrawerProps) {
  const audioPrefs = useGameStore((s) => s.audioPrefs);
  const audioBlocked = useGameStore((s) => s.audioBlocked);
  const actionError = useGameStore((s) => s.actionError);
  const setAudioVolume = useGameStore((s) => s.setAudioVolume);
  const setChimeEnabled = useGameStore((s) => s.setChimeEnabled);
  const setAudioUnlocked = useGameStore((s) => s.setAudioUnlocked);
  const setAudioBlocked = useGameStore((s) => s.setAudioBlocked);
  const setActionError = useGameStore((s) => s.setActionError);

  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmKey) return undefined;
    const t = window.setTimeout(() => setConfirmKey(null), 4_000);
    return () => window.clearTimeout(t);
  }, [confirmKey]);

  useEffect(() => {
    if (!open) {
      setConfirmKey(null);
      setActionError(null);
    }
  }, [open, setActionError]);

  if (!open) {
    return null;
  }

  const isActiveGame = phase !== 'LOBBY' && phase !== 'GAME_OVER';
  const canKick = phase === 'LOBBY' || isPaused;
  const canForceAdvance =
    phase === 'ROLE_REVEAL' ||
    phase === 'DAY_ANNOUNCEMENT' ||
    phase === 'VOTE_TIE_DEFENSE' ||
    phase === 'VOTE_RESOLUTION' ||
    isPaused;

  const runAction = async (
    key: string,
    fn: () => Promise<{ ok: boolean; code?: Parameters<typeof formatErrorCode>[0]; message?: string }>,
    closeOnSuccess = false,
  ) => {
    if (busyKey) return;
    setActionError(null);
    setBusyKey(key);
    try {
      const res = await fn();
      if (!res.ok && res.code) {
        setActionError(formatErrorCode(res.code, res.message));
      } else if (closeOnSuccess) {
        onClose();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmable = (key: string, action: () => void) => {
    if (confirmKey === key) {
      setConfirmKey(null);
      action();
    } else {
      setConfirmKey(key);
    }
  };

  const handleTestAudio = async () => {
    const ok = await audioController.unlockAudio();
    setAudioUnlocked(ok);
    setAudioBlocked(!ok);
  };

  return (
    <div
      className="absolute inset-0 z-50 flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Host controls"
    >
      <div
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-black/70"
      />

      <div className="animate-sheet-up ledger-scroll safe-bottom relative z-10 max-h-[84dvh] overflow-y-auto rounded-t-[18px] border-t border-edge bg-surface px-4 pt-3 sm:px-5">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#3f3b35]" aria-hidden="true" />

        <div className="mb-4 flex items-center justify-between border-b border-hairline pb-3.5">
          <h2 className="font-display text-[clamp(24px,7.5vw,30px)] leading-none tracking-[-0.02em] text-bone">
            Host controls
          </h2>
          <button
            type="button"
            aria-label="Close Host controls"
            onClick={onClose}
            className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-stone hover:bg-hover hover:text-bone"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {actionError && (
          <p
            role="alert"
            className="mb-3 flex items-center gap-2 rounded-panel border border-[#61241e] bg-[#141312] px-3 py-2.5 text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{actionError}</span>
          </p>
        )}

        {/* Speaker Audio Controls */}
        <div className="border-b border-hairline pb-4">
          <div className="mb-2 flex items-center justify-between text-[13px]">
            <span className="flex items-center gap-2 font-medium text-bone">
              <Volume2 className="h-4 w-4 text-stone" strokeWidth={1.75} aria-hidden="true" />
              Speaker volume
            </span>
            <span className="font-mono tabular-nums text-[12px] text-stone">
              {Math.round(audioPrefs.volume * 100)}%
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioPrefs.volume}
              onChange={(e) => setAudioVolume(Number(e.target.value))}
              aria-label="Speaker volume"
              className="h-12 min-w-[120px] flex-1 cursor-pointer accent-bone"
            />
            <button
              type="button"
              onClick={() => {
                void handleTestAudio();
              }}
              className={`tactile-press min-h-[48px] shrink-0 cursor-pointer rounded-panel border px-3 text-[12px] font-semibold ${
                audioBlocked
                  ? 'border-ochre bg-ochre text-canvas'
                  : 'border-edge text-bone'
              }`}
            >
              {audioBlocked ? 'Resume audio' : 'Test speaker audio'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setChimeEnabled(!audioPrefs.chimeEnabled)}
            className="tactile-press mt-2 flex min-h-[48px] w-full cursor-pointer items-center justify-between rounded-panel border border-hairline px-3 text-[13px] text-bone"
          >
            <span className="flex items-center gap-2">
              {audioPrefs.chimeEnabled ? (
                <Bell className="h-4 w-4 text-success-ink" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <BellOff className="h-4 w-4 text-dim" strokeWidth={1.75} aria-hidden="true" />
              )}
              Transition chimes
            </span>
            <span
              className={`text-[12px] font-semibold ${
                audioPrefs.chimeEnabled ? 'text-success-ink' : 'text-dim'
              }`}
            >
              {audioPrefs.chimeEnabled ? 'On' : 'Off'}
            </span>
          </button>
        </div>

        {/* Game Flow Actions */}
        {isActiveGame && (
          <div className="space-y-2 border-b border-hairline py-4">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => {
                void runAction(
                  'pause',
                  () =>
                    emitAck(
                      isPaused ? CLIENT_EVENTS.HOST_RESUME : CLIENT_EVENTS.HOST_PAUSE,
                      {},
                    ),
                  true,
                );
              }}
              className={`tactile-press flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-panel text-[14px] font-semibold disabled:opacity-45 ${
                isPaused
                  ? 'bg-sage text-bone'
                  : 'bg-bone text-canvas'
              }`}
            >
              {isPaused ? 'Resume game' : 'Pause game'}
            </button>

            {phase === 'DISCUSSION' && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => {
                  void runAction(
                    'end-discussion',
                    () => emitAck(CLIENT_EVENTS.HOST_END_DISCUSSION, {}),
                    true,
                  );
                }}
                className="tactile-press flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-panel border border-edge text-[14px] font-semibold text-bone disabled:opacity-45"
              >
                End discussion and start voting
              </button>
            )}

            {canForceAdvance && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => {
                  void runAction(
                    'force-advance',
                    () => emitAck(CLIENT_EVENTS.HOST_FORCE_ADVANCE, {}),
                    true,
                  );
                }}
                className="tactile-press flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-panel border border-edge text-[14px] font-semibold text-bone disabled:opacity-45"
              >
                Force advance phase
              </button>
            )}
          </div>
        )}

        {/* Kick Player (LOBBY or Paused) */}
        {canKick && players.some((p) => p.id !== hostPlayerId) && (
          <div className="border-b border-hairline py-4">
            <p className="mb-2 text-[12px] font-medium text-stone">
              Remove a player (tap twice)
            </p>
            <div className="divide-y divide-hairline">
              {players
                .filter((p) => p.id !== hostPlayerId)
                .map((p) => {
                  const key = `kick-${p.id}`;
                  const confirming = confirmKey === key;
                  return (
                    <div
                      key={p.id}
                      className="flex min-h-[52px] items-center justify-between gap-2 py-1"
                    >
                      <span className="truncate text-[14px] text-bone">
                        {p.displayName}
                        {!p.isConnected && (
                          <span className="ml-2 text-[12px] text-ochre">offline</span>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() =>
                          handleConfirmable(key, () => {
                            void runAction(key, () =>
                              emitAck(CLIENT_EVENTS.ROOM_KICK, { targetPlayerId: p.id }),
                            );
                          })
                        }
                        className={`tactile-press min-h-[48px] shrink-0 cursor-pointer rounded-panel px-3 text-[12px] font-semibold disabled:opacity-45 ${
                          confirming
                            ? 'bg-vermilion text-bone'
                            : 'border border-edge text-stone hover:text-bone'
                        }`}
                      >
                        {confirming ? 'Confirm kick' : 'Kick'}
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Destructive Active Game Actions */}
        {isActiveGame && (
          <div className="grid grid-cols-1 gap-2.5 pt-4 min-[340px]:grid-cols-2">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                handleConfirmable('restart', () => {
                  void runAction(
                    'restart',
                    () => emitAck(CLIENT_EVENTS.HOST_RESTART_LOBBY, {}),
                    true,
                  );
                })
              }
              className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border px-2 py-2 text-center text-[13px] leading-tight font-semibold disabled:opacity-45 ${
                confirmKey === 'restart'
                  ? 'border-ochre bg-ochre text-canvas'
                  : 'border-edge text-bone'
              }`}
            >
              {confirmKey === 'restart' ? 'Confirm restart' : 'Restart lobby'}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                handleConfirmable('end', () => {
                  void runAction(
                    'end',
                    () => emitAck(CLIENT_EVENTS.HOST_END_GAME, {}),
                    true,
                  );
                })
              }
              className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border px-2 py-2 text-center text-[13px] leading-tight font-semibold disabled:opacity-45 ${
                confirmKey === 'end'
                  ? 'border-vermilion bg-vermilion text-bone'
                  : 'border-[#61241e] text-[#ef8d82]'
              }`}
            >
              {confirmKey === 'end' ? 'Confirm end game' : 'End game'}
            </button>
          </div>
        )}

        <p className="mt-4 text-center text-[12px] text-dim">
          No secret roles, actions, or votes are shown here.
        </p>
      </div>
    </div>
  );
}
