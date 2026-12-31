import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellOff,
  FastForward,
  Pause,
  Play,
  Power,
  RotateCcw,
  Vote,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { CLIENT_EVENTS, type AudioMode, type GamePhase, type PublicPlayerDTO } from '@mafia/shared';
import { audioController } from '../audio/audioController.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';
import { BottomSheet } from './BottomSheet.js';
import { Button } from './Button.js';

export interface HostControlsDrawerProps {
  open: boolean;
  onClose: () => void;
  phase: GamePhase;
  isPaused: boolean;
  players: readonly PublicPlayerDTO[];
  hostPlayerId: string;
}

/**
 * Bottom sheet strictly for the Playing Host.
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
  const setAudioMode = useGameStore((s) => s.setAudioMode);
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

  const isActiveGame = phase !== 'LOBBY' && phase !== 'GAME_OVER';
  const canKick = phase === 'LOBBY' || isPaused;
  const kickablePlayers = players.filter((p) => p.id !== hostPlayerId);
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
    const ok =
      phase === 'LOBBY' && !audioBlocked
        ? await audioController.testSpeakerAudio()
        : await audioController.unlockAudio();
    setAudioUnlocked(ok);
    setAudioBlocked(!ok);
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      ariaLabel="Host controls"
      title="Host controls"
      closeLabel="Close Host controls"
      bodyClassName="space-y-6"
    >
      {actionError && (
        <p
          role="alert"
          className="animate-shake-x flex items-center gap-2 rounded-panel border border-danger-border bg-danger-surface px-4 py-3 text-[13px] font-medium text-danger-ink"
        >
          <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">{actionError}</span>
        </p>
      )}

      {/* Speaker Audio Section (grouped by spacing, zero nested cards) */}
      <section aria-label="Speaker audio" className="space-y-4">
        <h3 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
          Speaker audio
        </h3>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[15px]">
            <span className="flex items-center gap-2 font-medium text-bone">
              <Volume2 className="h-4 w-4 text-stone" strokeWidth={1.75} aria-hidden="true" />
              Volume
            </span>
            <span className="font-mono tabular-nums text-[12px] font-semibold text-ochre">
              {Math.round(audioPrefs.volume * 100)}%
            </span>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioPrefs.volume}
              onChange={(e) => setAudioVolume(Number(e.target.value))}
              aria-label="Speaker volume"
              className="h-11 min-w-[120px] flex-1 cursor-pointer accent-[#ead2a7]"
            />
            <button
              type="button"
              onClick={() => {
                void handleTestAudio();
              }}
              className={`tactile-press min-h-[44px] shrink-0 cursor-pointer rounded-panel border px-4 text-[13px] font-semibold whitespace-nowrap ${
                audioBlocked
                  ? 'border-ochre bg-ochre text-canvas'
                  : 'border-edge bg-canvas text-bone hover:bg-hover'
              }`}
            >
              {audioBlocked ? 'Resume audio' : 'Test audio'}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-[15px] font-medium text-bone">Sound mode</span>
          <div className="grid grid-cols-2 gap-1 rounded-panel border border-hairline bg-canvas p-1">
            {(
              [
                ['CLASSIC', 'Classic'],
                ['FUNNY', 'Funny'],
              ] as ReadonlyArray<readonly [AudioMode, string]>
            ).map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                aria-pressed={audioPrefs.mode === id}
                onClick={() => setAudioMode(id)}
                className={`tactile-press min-h-[44px] min-w-[76px] cursor-pointer rounded-[8px] px-3 text-[13px] whitespace-nowrap transition-colors ${
                  audioPrefs.mode === id
                    ? 'bg-bone font-semibold text-canvas'
                    : 'font-medium text-stone hover:text-bone'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={audioPrefs.chimeEnabled}
          onClick={() => setChimeEnabled(!audioPrefs.chimeEnabled)}
          className="tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 rounded-panel border border-hairline bg-canvas px-4 text-left hover:border-edge"
        >
          <span className="flex items-center gap-2.5 text-[15px] font-medium text-bone">
            {audioPrefs.chimeEnabled ? (
              <Bell
                key="bell-on"
                className="icon-morph h-4 w-4 text-success-ink"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <BellOff
                key="bell-off"
                className="icon-morph h-4 w-4 text-dim"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            Transition chimes
          </span>
          <span
            aria-hidden="true"
            className={`relative flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
              audioPrefs.chimeEnabled
                ? 'border-success-border bg-success-surface'
                : 'border-edge bg-surface'
            }`}
          >
            <span
              className={`h-5 w-5 rounded-full transition-transform ${
                audioPrefs.chimeEnabled
                  ? 'translate-x-5 bg-success-ink'
                  : 'translate-x-0 bg-stone'
              }`}
            />
          </span>
        </button>
      </section>

      {/* Game Flow Section */}
      {isActiveGame && (
        <section aria-label="Game flow" className="space-y-3 border-t border-hairline pt-6">
          <h3 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
            Game flow
          </h3>
          <div className="space-y-2">
            <Button
              variant={isPaused ? 'sage' : 'bone'}
              disabled={busyKey !== null}
              loading={busyKey === 'pause'}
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
            >
              {isPaused ? (
                <Play
                  key="play-icon"
                  className="icon-morph inline-block h-4 w-4 align-[-2px] mr-1.5"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              ) : (
                <Pause
                  key="pause-icon"
                  className="icon-morph inline-block h-4 w-4 align-[-2px] mr-1.5"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              )}
              {isPaused ? 'Resume game' : 'Pause game'}
            </Button>

            {phase === 'DISCUSSION' && (
              <Button
                variant="outline"
                disabled={busyKey !== null}
                loading={busyKey === 'end-discussion'}
                onClick={() => {
                  void runAction(
                    'end-discussion',
                    () => emitAck(CLIENT_EVENTS.HOST_END_DISCUSSION, {}),
                    true,
                  );
                }}
              >
                <Vote className="mr-1.5 inline-block h-4 w-4 align-[-2px] text-ochre" strokeWidth={1.75} aria-hidden="true" />
                Start voting
              </Button>
            )}

            {canForceAdvance && (
              <Button
                variant="outline"
                disabled={busyKey !== null}
                loading={busyKey === 'force-advance'}
                onClick={() => {
                  void runAction(
                    'force-advance',
                    () => emitAck(CLIENT_EVENTS.HOST_FORCE_ADVANCE, {}),
                    true,
                  );
                }}
              >
                <FastForward className="mr-1.5 inline-block h-4 w-4 align-[-2px] text-stone" strokeWidth={1.75} aria-hidden="true" />
                Advance phase
              </Button>
            )}
          </div>
        </section>
      )}

      {/* Remove Player Section */}
      {canKick && kickablePlayers.length > 0 && (
        <section aria-label="Remove player" className="space-y-3 border-t border-hairline pt-6">
          <div className="flex items-center justify-between">
            <h3 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
              Remove player
            </h3>
            <span className="text-[12px] text-dim">Tap twice</span>
          </div>
          <ul className="divide-y divide-hairline">
            {kickablePlayers.map((p) => {
              const key = `kick-${p.id}`;
              const confirming = confirmKey === key;
              const initial = (p.displayName.trim()[0] ?? '?').toUpperCase();
              return (
                <li
                  key={p.id}
                  className="flex min-h-[56px] items-center justify-between gap-3 py-2"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-canvas text-[13px] font-semibold text-stone"
                    >
                      {initial}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block break-words text-[15px] leading-snug font-medium text-bone">
                        {p.displayName}
                      </span>
                      {!p.isConnected && (
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-medium text-ochre">
                          <WifiOff className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          Offline
                        </span>
                      )}
                    </div>
                  </div>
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
                    className={`tactile-press min-h-[44px] min-w-[72px] shrink-0 cursor-pointer rounded-panel border px-3 text-[13px] font-semibold whitespace-nowrap disabled:opacity-45 ${
                      confirming
                        ? 'border-vermilion bg-vermilion text-bone'
                        : 'border-edge bg-canvas text-stone hover:text-bone'
                    }`}
                  >
                    {confirming ? 'Confirm' : 'Kick'}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Session Actions */}
      {isActiveGame && (
        <section aria-label="Session actions" className="space-y-3 border-t border-hairline pt-6">
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant={confirmKey === 'restart' ? 'bone' : 'outline'}
              size="sm"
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
            >
              <RotateCcw className="mr-1.5 inline-block h-3.5 w-3.5 align-[-2px]" strokeWidth={2} aria-hidden="true" />
              {confirmKey === 'restart' ? 'Confirm?' : 'Restart'}
            </Button>
            <Button
              variant="vermilion"
              size="sm"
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
            >
              <Power className="mr-1.5 inline-block h-3.5 w-3.5 align-[-2px]" strokeWidth={2} aria-hidden="true" />
              {confirmKey === 'end' ? 'Confirm?' : 'End game'}
            </Button>
          </div>
        </section>
      )}

      <p className="text-left text-[12px] leading-relaxed text-dim">
        No secret roles, actions, or votes are shown in this menu.
      </p>
    </BottomSheet>
  );
}
