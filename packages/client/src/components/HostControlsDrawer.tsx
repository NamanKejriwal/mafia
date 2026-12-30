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
  X,
} from 'lucide-react';
import { CLIENT_EVENTS, type AudioMode, type GamePhase, type PublicPlayerDTO } from '@mafia/shared';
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

  if (!open) {
    return null;
  }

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
    <div
      className="absolute inset-0 z-50 flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Host controls"
    >
      <div
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-black/75 backdrop-blur-[3px]"
      />

      <div className="animate-sheet-up relative z-10 flex max-h-[86dvh] flex-col overflow-hidden rounded-t-[24px] border-t border-hairline/90 bg-[#12110f] shadow-[0_-24px_64px_rgba(0,0,0,0.65)]">
        {/* Sticky Header */}
        <header className="shrink-0 border-b border-hairline/75 bg-[#12110f] px-4 pt-2.5 pb-3.5 sm:px-5">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-hairline" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-cinzel text-[20px] leading-none font-semibold tracking-[0.04em] text-bone">
              Host controls
            </h2>
            <button
              type="button"
              aria-label="Close Host controls"
              onClick={onClose}
              className="tactile-press flex h-10 w-10 min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-full border border-hairline/80 bg-black/40 text-stone hover:border-edge hover:text-bone"
            >
              <X className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="ledger-scroll safe-bottom min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pt-4 pb-6 sm:px-5">
          {actionError && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-2xl border border-[#9e3f35]/55 bg-[#2a1310]/80 px-3.5 py-3 text-[13px] font-medium text-[#ef8d82]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              <span>{actionError}</span>
            </p>
          )}

          {/* Speaker Audio Card */}
          <section aria-label="Speaker audio">
            <h3 className="mb-2 px-1 text-[11px] font-semibold tracking-[0.14em] text-dim uppercase">
              Speaker audio
            </h3>
            <div className="divide-y divide-hairline/60 overflow-hidden rounded-2xl border border-hairline/80 bg-surface/50">
              {/* Volume + Test */}
              <div className="px-4 py-3.5">
                <div className="mb-2 flex items-center justify-between text-[13.5px]">
                  <span className="flex items-center gap-2 font-medium text-bone">
                    <Volume2 className="h-4 w-4 text-stone" strokeWidth={1.75} aria-hidden="true" />
                    Speaker volume
                  </span>
                  <span className="font-mono text-[12px] font-semibold tabular-nums text-ochre">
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
                    className="h-10 min-w-[120px] flex-1 cursor-pointer accent-[#ead2a7]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void handleTestAudio();
                    }}
                    className={`tactile-press min-h-[38px] shrink-0 cursor-pointer rounded-full border px-3.5 text-[12px] font-semibold transition-colors ${
                      audioBlocked
                        ? 'border-ochre bg-ochre text-[#12110f]'
                        : 'border-hairline/90 bg-black/45 text-bone hover:border-edge'
                    }`}
                  >
                    {audioBlocked ? 'Resume audio' : 'Test speaker audio'}
                  </button>
                </div>
              </div>

              {/* Sound Mode */}
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="text-[13.5px] font-medium text-bone">Sound mode</span>
                <div className="grid grid-cols-2 gap-1 rounded-full border border-hairline/85 bg-black/50 p-1">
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
                      className={`tactile-press min-h-[32px] min-w-[68px] cursor-pointer rounded-full px-3 text-[12px] transition-colors ${
                        audioPrefs.mode === id
                          ? 'bg-bone font-semibold text-[#12110f]'
                          : 'font-medium text-stone hover:text-bone'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Transition Chimes Switch */}
              <button
                type="button"
                role="switch"
                aria-checked={audioPrefs.chimeEnabled}
                onClick={() => setChimeEnabled(!audioPrefs.chimeEnabled)}
                className="tactile-press flex min-h-[54px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left"
              >
                <span className="flex items-center gap-2.5 text-[13.5px] font-medium text-bone">
                  {audioPrefs.chimeEnabled ? (
                    <Bell className="h-4 w-4 text-[#86efac]" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <BellOff className="h-4 w-4 text-dim" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  Transition chimes
                </span>
                <span
                  aria-hidden="true"
                  className={`relative flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors ${
                    audioPrefs.chimeEnabled
                      ? 'border-[#3b7257]/80 bg-[#1a4731]'
                      : 'border-hairline bg-black/55'
                  }`}
                >
                  <span
                    className={`h-5 w-5 rounded-full transition-transform ${
                      audioPrefs.chimeEnabled
                        ? 'translate-x-5 bg-[#86efac]'
                        : 'translate-x-0 bg-stone/75'
                    }`}
                  />
                </span>
              </button>
            </div>
          </section>

          {/* Game Flow Section */}
          {isActiveGame && (
            <section aria-label="Game flow">
              <h3 className="mb-2 px-1 text-[11px] font-semibold tracking-[0.14em] text-dim uppercase">
                Game flow
              </h3>
              <div className="space-y-2.5">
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
                  className={`tactile-press flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl text-[14px] font-semibold transition-colors disabled:opacity-45 ${
                    isPaused
                      ? 'bg-[#2c6649] text-bone hover:bg-[#357857]'
                      : 'bg-bone text-[#12110f]'
                  }`}
                >
                  {isPaused ? (
                    <Play className="h-4 w-4" strokeWidth={2.1} aria-hidden="true" />
                  ) : (
                    <Pause className="h-4 w-4" strokeWidth={2.1} aria-hidden="true" />
                  )}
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
                    className="tactile-press flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-hairline/90 bg-surface/60 px-3 text-[13.5px] font-semibold text-bone hover:border-edge disabled:opacity-45"
                  >
                    <Vote className="h-4 w-4 text-ochre" strokeWidth={1.85} aria-hidden="true" />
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
                    className="tactile-press flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-hairline/90 bg-surface/60 px-3 text-[13.5px] font-semibold text-bone hover:border-edge disabled:opacity-45"
                  >
                    <FastForward className="h-4 w-4 text-stone" strokeWidth={1.85} aria-hidden="true" />
                    Force advance phase
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Remove Player Card (LOBBY or Paused) */}
          {canKick && kickablePlayers.length > 0 && (
            <section aria-label="Remove player">
              <div className="mb-2 flex items-center justify-between px-1">
                <h3 className="text-[11px] font-semibold tracking-[0.14em] text-dim uppercase">
                  Remove player
                </h3>
                <span className="text-[11px] text-dim">Tap twice</span>
              </div>
              <div className="divide-y divide-hairline/60 overflow-hidden rounded-2xl border border-hairline/80 bg-surface/50">
                {kickablePlayers.map((p) => {
                  const key = `kick-${p.id}`;
                  const confirming = confirmKey === key;
                  const initial = (p.displayName.trim()[0] ?? '?').toUpperCase();
                  return (
                    <div
                      key={p.id}
                      className="flex min-h-[56px] items-center justify-between gap-3 px-3.5 py-2.5 sm:px-4"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-black/40 text-[12px] font-semibold text-stone"
                        >
                          {initial}
                        </span>
                        <span className="truncate text-[14.5px] font-medium text-bone">
                          {p.displayName}
                        </span>
                        {!p.isConnected && (
                          <span className="shrink-0 rounded-full border border-ochre/35 bg-[#201a11] px-2 py-0.5 text-[10px] font-semibold text-ochre">
                            Offline
                          </span>
                        )}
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
                        className={`tactile-press min-h-[36px] min-w-[58px] shrink-0 cursor-pointer rounded-full border px-3 text-[12px] font-semibold transition-colors disabled:opacity-45 ${
                          confirming
                            ? 'border-[#b84439] bg-vermilion text-bone'
                            : 'border-hairline/90 bg-black/35 text-stone hover:border-edge hover:text-bone'
                        }`}
                      >
                        {confirming ? 'Confirm kick' : 'Kick'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Destructive Actions */}
          {isActiveGame && (
            <section aria-label="Session actions">
              <div className="grid grid-cols-1 gap-2.5 min-[340px]:grid-cols-2">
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
                  className={`tactile-press flex min-h-[48px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-[13px] leading-tight font-semibold transition-colors disabled:opacity-45 ${
                    confirmKey === 'restart'
                      ? 'border-ochre bg-ochre text-[#12110f]'
                      : 'border-hairline/90 bg-surface/50 text-bone hover:border-edge'
                  }`}
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>{confirmKey === 'restart' ? 'Confirm restart' : 'Restart lobby'}</span>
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
                  className={`tactile-press flex min-h-[48px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-[13px] leading-tight font-semibold transition-colors disabled:opacity-45 ${
                    confirmKey === 'end'
                      ? 'border-[#b84439] bg-vermilion text-bone'
                      : 'border-[#9e3f35]/55 bg-[#2a1310]/45 text-[#ef8d82] hover:bg-[#2a1310]/75'
                  }`}
                >
                  <Power className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>{confirmKey === 'end' ? 'Confirm end game' : 'End game'}</span>
                </button>
              </div>
            </section>
          )}

          <p className="text-center text-[12px] text-dim">
            No secret roles, actions, or votes are shown here.
          </p>
        </div>
      </div>
    </div>
  );
}
