import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Minus,
  Plus,
  Settings2,
  Volume2,
  WifiOff,
} from 'lucide-react';
import {
  CLIENT_EVENTS,
  CONFIG_BOUNDS,
  getSuggestedPreset,
  validateGameConfig,
  type ClientGameSnapshot,
  type GameMode,
  type RoomConfigUpdatePayload,
  type TieBreakRule,
} from '@mafia/shared';
import { audioController } from '../audio/audioController.js';
import { Button } from '../components/Button.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

export interface LobbyScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onLeaveRoom: () => Promise<void>;
}

export function LobbyScreen({ snapshot, onOpenHostMenu, onLeaveRoom }: LobbyScreenProps) {
  const { roomCode, players, config, me } = snapshot;
  const isHost = me.isHost;

  const audioUnlocked = useGameStore((s) => s.audioUnlocked);
  const setAudioUnlocked = useGameStore((s) => s.setAudioUnlocked);
  const setAudioBlocked = useGameStore((s) => s.setAudioBlocked);
  const actionError = useGameStore((s) => s.actionError);
  const setActionError = useGameStore((s) => s.setActionError);

  const [rulesOpen, setRulesOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [kickConfirm, setKickConfirm] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  type TimerKey = 'wakeBufferSec' | 'nightActionSec' | 'discussionSec' | 'votingSec';
  const [focusedTimer, setFocusedTimer] = useState<TimerKey | null>(null);
  const [timerDrafts, setTimerDrafts] = useState<Record<TimerKey, string>>(() => ({
    wakeBufferSec: String(config.wakeBufferSec),
    nightActionSec: String(config.nightActionSec),
    discussionSec: String(config.discussionSec),
    votingSec: String(config.votingSec),
  }));

  useEffect(() => {
    setTimerDrafts((prev) => ({
      wakeBufferSec:
        focusedTimer === 'wakeBufferSec' ? prev.wakeBufferSec : String(config.wakeBufferSec),
      nightActionSec:
        focusedTimer === 'nightActionSec' ? prev.nightActionSec : String(config.nightActionSec),
      discussionSec:
        focusedTimer === 'discussionSec' ? prev.discussionSec : String(config.discussionSec),
      votingSec: focusedTimer === 'votingSec' ? prev.votingSec : String(config.votingSec),
    }));
  }, [
    config.wakeBufferSec,
    config.nightActionSec,
    config.discussionSec,
    config.votingSec,
    focusedTimer,
  ]);

  const commitTimer = (key: TimerKey) => {
    setFocusedTimer((curr) => (curr === key ? null : curr));
    const parsed = Number.parseInt(timerDrafts[key], 10);
    if (!Number.isFinite(parsed)) {
      setTimerDrafts((prev) => ({ ...prev, [key]: String(config[key]) }));
      return;
    }
    const bounds = CONFIG_BOUNDS[key];
    const clamped = Math.max(bounds.min, Math.min(bounds.max, parsed));
    setTimerDrafts((prev) => ({ ...prev, [key]: String(clamped) }));
    if (clamped !== config[key]) {
      void patchConfig({ [key]: clamped });
    }
  };

  useEffect(() => {
    if (!kickConfirm) return undefined;
    const t = window.setTimeout(() => setKickConfirm(null), 3_500);
    return () => window.clearTimeout(t);
  }, [kickConfirm]);

  const suggested = getSuggestedPreset(players.length);
  const villagers =
    players.length - (config.killerCount + config.doctorCount + config.policeCount);
  const validation = validateGameConfig(players.length, config);
  const matchesPreset =
    config.killerCount === suggested.killerCount &&
    config.doctorCount === suggested.doctorCount &&
    config.policeCount === suggested.policeCount;

  const patchConfig = async (patch: RoomConfigUpdatePayload) => {
    setLocalError(null);
    setActionError(null);
    const res = await emitAck(CLIENT_EVENTS.ROOM_CONFIG_UPDATE, patch);
    if (!res.ok) {
      setLocalError(formatErrorCode(res.code, res.message));
    }
  };

  const handleCopy = () => {
    const url = `${window.location.origin}/?room=${roomCode}`;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_800);
  };

  const handleKick = async (playerId: string) => {
    setLocalError(null);
    const res = await emitAck(CLIENT_EVENTS.ROOM_KICK, { targetPlayerId: playerId });
    if (!res.ok) {
      setLocalError(formatErrorCode(res.code, res.message));
    }
  };

  const handleTestAudio = async () => {
    setLocalError(null);
    const ok = await audioController.unlockAudio();
    setAudioUnlocked(ok);
    setAudioBlocked(!ok);
    if (!ok) {
      setLocalError('Audio was blocked by your browser. Tap again with silent mode off.');
    }
  };

  const handleStart = async () => {
    if (!validation.valid || !audioUnlocked || starting) return;
    setLocalError(null);
    setActionError(null);
    setStarting(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_START, {});
      if (!res.ok) {
        setLocalError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setStarting(false);
    }
  };

  const stepper = (
    label: string,
    val: number,
    min: number,
    max: number,
    onChange: (next: number) => void,
  ) => (
    <div className="flex items-center justify-between py-2">
      <span className="text-[14px] font-medium text-[#f2ede4]">{label}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={val <= min}
          onClick={() => onChange(Math.max(min, val - 1))}
          className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-[8px] border border-[#33302b] text-[#f2ede4] hover:bg-[#22201d] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Minus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <span className="font-mono tabular-nums w-6 text-center text-[15px] font-medium">
          {val}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          disabled={val >= max}
          onClick={() => onChange(Math.min(max, val + 1))}
          className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-[8px] border border-[#33302b] text-[#f2ede4] hover:bg-[#22201d] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const displayedError = localError ?? actionError;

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
          <span className="truncate text-[13px] font-medium text-[#a19b91]">
            {players.length}/{config.maxPlayers} joined
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 px-2 text-[13px] font-medium text-[#f2ede4] underline underline-offset-4 hover:text-[#c89b3c]"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#3b8c5e]" strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            )}
            {copied ? 'Copied' : 'Copy link'}
          </button>
          {isHost && (
            <button
              type="button"
              onClick={onOpenHostMenu}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#33302b] px-3 text-[12px] font-semibold text-[#f2ede4] hover:bg-[#1a1917]"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Host
            </button>
          )}
        </div>
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        <div className="border-b border-[#282622] px-5 py-5">
          <p className="text-[12px] text-[#a19b91]">Share this code</p>
          <p className="font-mono mt-0.5 text-[42px] leading-none font-semibold tracking-[0.14em] text-[#f2ede4]">
            {roomCode}
          </p>
        </div>

        {/* Hairline Player Roster */}
        <section className="border-b border-[#282622]">
          <div className="divide-y divide-[#282622]">
            {players.map((p, idx) => {
              const isConfirm = kickConfirm === p.id;
              return (
                <div
                  key={p.id}
                  className="animate-fade-up flex min-h-[52px] items-center justify-between gap-2 px-5 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="font-mono tabular-nums w-5 shrink-0 text-[11px] text-[#6e6a62]">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate text-[15px] font-medium text-[#f2ede4]">
                      {p.displayName}
                    </span>
                    {p.isHost && (
                      <span className="shrink-0 text-[12px] text-[#a19b91]">Host</span>
                    )}
                    {p.id === me.id && (
                      <span className="shrink-0 text-[12px] text-[#c89b3c]">You</span>
                    )}
                    {!p.isConnected && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#c89b3c]">
                        <WifiOff className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        offline
                      </span>
                    )}
                  </div>
                  {isHost && p.id !== me.id && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isConfirm) {
                          setKickConfirm(null);
                          void handleKick(p.id);
                        } else {
                          setKickConfirm(p.id);
                        }
                      }}
                      className={`tactile-press min-h-[48px] shrink-0 cursor-pointer rounded-[6px] px-3 text-[12px] font-medium ${
                        isConfirm
                          ? 'bg-[#d43b2c] text-[#f2ede4]'
                          : 'text-[#a19b91] hover:bg-[#1a1917] hover:text-[#f2ede4]'
                      }`}
                    >
                      {isConfirm ? 'Confirm' : 'Remove'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {players.length < 4 && (
            <p className="border-t border-dashed border-[#282622] px-5 py-3 text-[13px] text-[#a19b91]">
              Share code <span className="font-mono text-[#f2ede4]">{roomCode}</span> so friends
              can join ({4 - players.length} more needed).
            </p>
          )}
        </section>

        {/* Lineup & Rules */}
        <section className="border-b border-[#282622]">
          <div className="px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[14px] font-medium text-[#f2ede4]">
                  {config.killerCount} Killer{config.killerCount !== 1 ? 's' : ''},{' '}
                  {config.doctorCount} Doctor{config.doctorCount !== 1 ? 's' : ''},{' '}
                  {config.policeCount} Police,{' '}
                  <span className={villagers < 0 ? 'text-[#ef8d82]' : 'text-[#a19b91]'}>
                    {villagers} Villager{villagers !== 1 ? 's' : ''}
                  </span>
                </p>
                <p className="mt-1 text-[12px] text-[#6e6a62]">
                  {config.gameMode === 'CLASSIC'
                    ? 'Classic mode (roles hidden)'
                    : config.gameMode === 'ROLE_REVEAL'
                      ? 'Full role reveal on death'
                      : 'Killer / Not Killer reveal'}{' '}
                  · {config.tieBreakRule === 'RUNOFF' ? 'Tie runoff' : 'Full revote'} · Night{' '}
                  {config.nightActionSec}s / Day {config.discussionSec}s / Vote {config.votingSec}s
                </p>
              </div>
              {isHost && !matchesPreset && players.length >= 4 && (
                <button
                  type="button"
                  onClick={() => {
                    void patchConfig(suggested);
                  }}
                  className="tactile-press min-h-[48px] shrink-0 cursor-pointer rounded-[8px] border border-[#33302b] px-2.5 text-[11px] font-semibold text-[#c89b3c] hover:bg-[#1a1917]"
                >
                  Use preset
                </button>
              )}
            </div>
            {players.length >= 4 && (
              <p className="mt-1.5 text-[12px] text-[#a19b91]">
                Suggested for {players.length}: {suggested.killerCount}K · {suggested.doctorCount}D
                · {suggested.policeCount}P
              </p>
            )}
          </div>

          {isHost && (
            <>
              <button
                type="button"
                aria-expanded={rulesOpen}
                onClick={() => setRulesOpen((v) => !v)}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-between border-t border-[#282622] px-5 text-[13px] font-medium text-[#a19b91] hover:bg-[#1a1917] hover:text-[#f2ede4]"
              >
                <span>Customize rules</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-150 ${
                    rulesOpen ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>

              {rulesOpen && (
                <div className="border-t border-[#282622] bg-[#161513] px-5 pt-2 pb-5">
                  <div className="divide-y divide-[#282622]">
                    {stepper(
                      'Killers',
                      config.killerCount,
                      CONFIG_BOUNDS.killerCount.min,
                      CONFIG_BOUNDS.killerCount.max,
                      (killerCount) => {
                        void patchConfig({ killerCount });
                      },
                    )}
                    {stepper(
                      'Doctors',
                      config.doctorCount,
                      CONFIG_BOUNDS.doctorCount.min,
                      CONFIG_BOUNDS.doctorCount.max,
                      (doctorCount) => {
                        void patchConfig({ doctorCount });
                      },
                    )}
                    {stepper(
                      'Police',
                      config.policeCount,
                      CONFIG_BOUNDS.policeCount.min,
                      CONFIG_BOUNDS.policeCount.max,
                      (policeCount) => {
                        void patchConfig({ policeCount });
                      },
                    )}
                  </div>

                  <div className="mt-4 space-y-4 border-t border-[#282622] pt-4">
                    <div>
                      <p className="mb-1.5 text-[12px] text-[#a19b91]">Reveal on elimination</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            ['CLASSIC', 'Classic'],
                            ['ROLE_REVEAL', 'Full role'],
                            ['KILLER_REVEAL', 'Killer?'],
                          ] as ReadonlyArray<readonly [GameMode, string]>
                        ).map(([id, lbl]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              void patchConfig({ gameMode: id });
                            }}
                            className={`tactile-press min-h-[48px] cursor-pointer rounded-[8px] border text-[12px] font-medium ${
                              config.gameMode === id
                                ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                                : 'border-[#33302b] text-[#a19b91]'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="mb-1.5 text-[12px] text-[#a19b91]">
                        On vote tie (Skip stays enabled)
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['RUNOFF', 'Runoff (tied only)'],
                            ['FULL_REVOTE', 'Full revote'],
                          ] as ReadonlyArray<readonly [TieBreakRule, string]>
                        ).map(([id, lbl]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              void patchConfig({ tieBreakRule: id });
                            }}
                            className={`tactile-press min-h-[48px] cursor-pointer rounded-[8px] border text-[12px] font-medium ${
                              config.tieBreakRule === id
                                ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                                : 'border-[#33302b] text-[#a19b91]'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {(
                        [
                          {
                            key: 'wakeBufferSec',
                            label: 'Wake buffer (s)',
                            val: config.wakeBufferSec,
                            bounds: CONFIG_BOUNDS.wakeBufferSec,
                          },
                          {
                            key: 'nightActionSec',
                            label: 'Night turn (s)',
                            val: config.nightActionSec,
                            bounds: CONFIG_BOUNDS.nightActionSec,
                          },
                          {
                            key: 'discussionSec',
                            label: 'Discussion (s)',
                            val: config.discussionSec,
                            bounds: CONFIG_BOUNDS.discussionSec,
                          },
                          {
                            key: 'votingSec',
                            label: 'Voting (s)',
                            val: config.votingSec,
                            bounds: CONFIG_BOUNDS.votingSec,
                          },
                        ] as const
                      ).map((t) => (
                        <label
                          key={t.key}
                          className="rounded-[8px] border border-[#2f2c27] bg-[#1a1917] p-2.5 text-center"
                        >
                          <span className="block text-[11px] text-[#a19b91]">{t.label}</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={t.bounds.min}
                            max={t.bounds.max}
                            value={timerDrafts[t.key]}
                            onFocus={() => setFocusedTimer(t.key)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setTimerDrafts((prev) => ({ ...prev, [t.key]: raw }));
                            }}
                            onBlur={() => commitTimer(t.key)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              }
                            }}
                            className="font-mono tabular-nums mt-0.5 min-h-[36px] w-full bg-transparent text-center text-[16px] font-medium text-[#f2ede4] outline-none"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Mandatory Speaker Test (Host Only) */}
        {isHost && (
          <button
            type="button"
            onClick={() => {
              void handleTestAudio();
            }}
            className="tactile-press flex min-h-[54px] w-full cursor-pointer items-center justify-between border-b border-[#282622] px-5 text-left hover:bg-[#1a1917]"
          >
            <span className="flex items-center gap-2.5 text-[14px] font-medium text-[#f2ede4]">
              <Volume2
                className={`h-4 w-4 ${audioUnlocked ? 'text-[#3b8c5e]' : 'text-[#c89b3c]'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              {audioUnlocked ? 'Speaker audio ready' : 'Test speaker audio'}
            </span>
            <span
              className={`text-[12px] font-semibold ${
                audioUnlocked ? 'text-[#3b8c5e]' : 'text-[#c89b3c]'
              }`}
            >
              {audioUnlocked ? 'Ready' : 'Required'}
            </span>
          </button>
        )}

        {!validation.valid && (
          <p
            role="alert"
            className="flex items-center gap-2 px-5 py-3 text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{validation.reason}</span>
          </p>
        )}

        {displayedError && (
          <p
            role="alert"
            className="flex items-center gap-2 px-5 py-3 text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{displayedError}</span>
          </p>
        )}
      </div>

      <div className="safe-bottom border-t border-[#282622] bg-[#111110] px-5 pt-3">
        {isHost ? (
          <>
            {!audioUnlocked && validation.valid && (
              <p className="mb-2 text-center text-[12px] text-[#c89b3c]">
                Tap Test speaker audio above to unlock Start game.
              </p>
            )}
            <Button
              variant="vermilion"
              disabled={!validation.valid || !audioUnlocked}
              loading={starting}
              onClick={() => {
                void handleStart();
              }}
            >
              Start game
            </Button>
          </>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center text-[14px] text-[#a19b91]">
            Waiting for host to start.
          </div>
        )}
      </div>
    </div>
  );
}
