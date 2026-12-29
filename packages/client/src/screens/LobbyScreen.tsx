import { useEffect, useRef, useState } from 'react';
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

const timers = [
  { key: 'wakeBufferSec', label: 'Wake buffer' },
  { key: 'nightActionSec', label: 'Night turn' },
  { key: 'discussionSec', label: 'Discussion' },
  { key: 'votingSec', label: 'Voting' },
] as const;
type TimerKey = (typeof timers)[number]['key'];
type TimerDrafts = Partial<Record<TimerKey, string>>;

export interface LobbyScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onLeaveRoom: () => Promise<void>;
}

export function LobbyScreen({ snapshot, onOpenHostMenu, onLeaveRoom }: LobbyScreenProps) {
  const { roomCode, players, config, me } = snapshot;
  const isHost = me.isHost;
  const guests = players.filter((p) => !p.isHost);
  const readyCount = guests.filter((p) => p.isConnected && p.lobbyReady).length;
  const waitingCount = guests.length - readyCount;
  const everyoneReady = guests.length > 0 && waitingCount === 0;
  const myReady = players.some((p) => p.id === me.id && p.isConnected && p.lobbyReady);
  const [changingReady, setChangingReady] = useState(false);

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

  // Only edited fields override snapshots while the host types or a save is pending.
  const [timerDrafts, setTimerDrafts] = useState<TimerDrafts>({});
  const pendingSave = useRef<{ drafts: TimerDrafts; result: Promise<boolean> } | null>(null);
  const timerPatch: RoomConfigUpdatePayload = {};
  const invalidTimer = timers.find(({ key }) => {
    const raw = timerDrafts[key];
    if (raw === undefined) return false;
    const value = Number(raw);
    const { min, max } = CONFIG_BOUNDS[key];
    if (!/^\d+$/.test(raw) || value < min || value > max) return true;
    if (value !== config[key]) timerPatch[key] = value;
    return false;
  });

  useEffect(() => {
    if (!kickConfirm) return undefined;
    const t = window.setTimeout(() => setKickConfirm(null), 3_500);
    return () => window.clearTimeout(t);
  }, [kickConfirm]);

  const suggested = getSuggestedPreset(players.length);
  const villagers =
    players.length - (config.killerCount + config.doctorCount + config.policeCount);
  const validation = validateGameConfig(players.length, config);
  const startBlocker = (() => {
    if (players.length < 4) return 'At least 4 players are needed.';
    if (!validation.valid || invalidTimer) return 'Check the rules and timers.';
    if (waitingCount) return `Waiting for ${waitingCount} player${waitingCount === 1 ? '' : 's'} to get ready.`;
    if (!audioUnlocked) return 'Tap Test speaker audio to unlock.';
    return null;
  })();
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
    return res.ok;
  };

  const saveTimers = () => {
    if (invalidTimer) return Promise.resolve(false);
    if (pendingSave.current?.drafts === timerDrafts) return pendingSave.current.result;
    if (Object.keys(timerPatch).length === 0) {
      if (!pendingSave.current && Object.keys(timerDrafts).length) setTimerDrafts({});
      return pendingSave.current?.result ?? Promise.resolve(true);
    }

    // Blur and Start can fire on the same tap. Share the request and keep newer edits.
    const result = patchConfig(timerPatch).then((ok) => {
      if (pendingSave.current?.drafts === timerDrafts) {
        pendingSave.current = null;
        if (ok) setTimerDrafts((current) => current === timerDrafts ? {} : current);
      }
      return ok;
    });
    pendingSave.current = { drafts: timerDrafts, result };
    return result;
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

  const toggleReady = async () => {
    if (changingReady || starting) return;
    setChangingReady(true);
    setLocalError(null);
    setActionError(null);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_READY, { ready: !myReady });
      if (!res.ok) setLocalError(formatErrorCode(res.code, res.message));
    } finally {
      setChangingReady(false);
    }
  };

  const handleStart = async () => {
    if (startBlocker || starting) return;
    setLocalError(null);
    setActionError(null);
    setStarting(true);
    try {
      if (!(await saveTimers())) return;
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
      <span className="text-[14px] font-medium text-bone">{label}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={val <= min}
          onClick={() => onChange(Math.max(min, val - 1))}
          className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-panel border border-edge text-bone hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35"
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
          className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-panel border border-edge text-bone hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const displayedError = localError ?? actionError;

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
          <span className="truncate text-[13px] font-medium text-stone">
            {players.length}/{config.maxPlayers} joined
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {isHost && (
            <button
              type="button"
              onClick={onOpenHostMenu}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-edge px-3 text-[12px] font-semibold text-bone hover:bg-surface"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Host
            </button>
          )}
        </div>
      </div>

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain [scroll-padding-block:12px]">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-hairline bg-surface px-5 py-5">
          <div>
          <p className="text-[13px] text-stone">Room code</p>
          <p className="font-mono mt-0.5 text-[42px] leading-none font-semibold tracking-[0.14em] text-bone">
            {roomCode}
          </p>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-control px-3 text-[13px] font-semibold text-ochre hover:bg-hover"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-success-ink" strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            )}
            {copied ? 'Copied' : 'Copy invite link'}
          </button>
        </div>

        {/* Lineup & Rules */}
        <section className="border-b border-hairline">
          <div className="px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[14px] font-medium text-bone">
                  {villagers < 0 ? 'Roles will depend on the final player count.' : <>
                  {config.killerCount} Killer{config.killerCount !== 1 ? 's' : ''},{' '}
                  {config.doctorCount} Doctor{config.doctorCount !== 1 ? 's' : ''},{' '}
                  {config.policeCount} Police,{' '}
                  <span className={villagers < 0 ? 'text-[#ef8d82]' : 'text-stone'}>
                    {villagers} Villager{villagers !== 1 ? 's' : ''}
                  </span>
                  </>}
                </p>
                <p className="mt-1 text-[12px] text-dim">
                  {config.gameMode === 'CLASSIC'
                    ? 'Classic (only voted-out Killers revealed)'
                    : 'Masked (roles hidden until game over)'}{' '}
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
                  className="tactile-press min-h-[48px] shrink-0 cursor-pointer rounded-panel border border-edge px-2.5 text-[11px] font-semibold text-ochre hover:bg-surface"
                >
                  Use preset
                </button>
              )}
            </div>
            {isHost && !matchesPreset && players.length >= 4 && (
              <p className="mt-1.5 text-[12px] text-stone">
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
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-between border-t border-hairline px-5 text-[13px] font-medium text-stone hover:bg-surface hover:text-bone"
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
                <div className="border-t border-hairline bg-[#161513] px-5 pt-2 pb-5">
                  <div className="divide-y divide-hairline">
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

                  <div className="mt-4 space-y-4 border-t border-hairline pt-4">
                    <div>
                      <p className="mb-1.5 text-[12px] text-stone">Reveal on elimination</p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['CLASSIC', 'Classic'],
                            ['MASKED', 'Masked'],
                          ] as ReadonlyArray<readonly [GameMode, string]>
                        ).map(([id, lbl]) => (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={config.gameMode === id}
                            onClick={() => {
                              void patchConfig({ gameMode: id });
                            }}
                            className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border text-[12px] font-medium ${
                              config.gameMode === id
                                ? 'border-bone bg-bone text-canvas'
                                : 'border-edge text-stone'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      <p aria-live="polite" className="mt-2 text-[12px] leading-4 text-stone">
                        {config.gameMode === 'MASKED'
                          ? 'All roles stay hidden until game over.'
                          : 'Only voted-out Killers are revealed.'}
                      </p>
                    </div>

                    <div>
                      <p className="mb-1.5 text-[12px] text-stone">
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
                            className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border text-[12px] font-medium ${
                              config.tieBreakRule === id
                                ? 'border-bone bg-bone text-canvas'
                                : 'border-edge text-stone'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className="grid grid-cols-2 gap-2 pt-1"
                      onBlur={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget)) void saveTimers();
                      }}
                    >
                      {timers.map(({ key, label }) => {
                        const { min, max } = CONFIG_BOUNDS[key];
                        return (
                          <label
                            key={key}
                            className="rounded-panel border border-edge bg-surface p-2.5 text-center"
                          >
                            <span className="block text-[12px] text-stone">
                              {label} ({min}–{max}s)
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              enterKeyHint="done"
                              data-keep-input-visible
                              pattern="[0-9]*"
                              aria-label={label + ' (s)'}
                              aria-invalid={invalidTimer?.key === key}
                              disabled={starting}
                              value={timerDrafts[key] ?? String(config[key])}
                              onChange={(event) => {
                                const raw = event.target.value;
                                setTimerDrafts((prev) => ({ ...prev, [key]: raw }));
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') event.currentTarget.blur();
                              }}
                              className="font-mono tabular-nums mt-0.5 min-h-[48px] w-full rounded-panel bg-canvas text-center text-[16px] font-medium text-bone aria-invalid:text-[#ef8d82]"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Hairline Player Roster */}
        <section className="border-b border-hairline">
          <div className="divide-y divide-hairline">
            {players.map((p, idx) => {
              const isConfirm = kickConfirm === p.id;
              return (
                <div
                  key={p.id}
                  className="animate-fade-up flex min-h-[52px] items-center justify-between gap-2 px-5 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="font-mono tabular-nums w-5 shrink-0 text-[11px] text-dim">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate text-[15px] font-medium text-bone">
                      {p.displayName}
                    </span>
                    {p.isHost && (
                      <span className="shrink-0 text-[12px] text-stone">Host</span>
                    )}
                    {p.id === me.id && (
                      <span className="shrink-0 text-[12px] text-ochre">You</span>
                    )}
                  </div>
                  <div className="ml-auto shrink-0">
                    {!p.isConnected ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-ochre">
                        <WifiOff className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        Offline
                      </span>
                    ) : p.isHost ? null : p.lobbyReady ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#7dd3a2]">
                        <Check size={15} strokeWidth={2.5} aria-hidden="true" /> Ready
                      </span>
                    ) : (
                      <span className="text-xs text-stone">Waiting</span>
                    )}
                  </div>
                  {isHost && (
                    <div className="w-[68px] shrink-0">
                      {p.id !== me.id && (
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
                          className={`tactile-press min-h-[48px] w-full cursor-pointer rounded-[6px] text-[12px] font-medium ${
                            isConfirm
                              ? 'bg-vermilion text-bone'
                              : 'text-stone hover:bg-surface hover:text-bone'
                          }`}
                        >
                          {isConfirm ? 'Confirm' : 'Remove'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {players.length < 4 && (
            <p className="border-t border-dashed border-hairline px-5 py-3 text-[13px] text-stone">
              {4 - players.length} more {players.length === 3 ? 'player' : 'players'} needed to start.
            </p>
          )}
        </section>


        {invalidTimer && (
          <p role="alert" className="px-5 py-3 text-[13px] text-[#ef8d82]">
            {invalidTimer.label} must be a whole number between {CONFIG_BOUNDS[invalidTimer.key].min}
            {' '}and {CONFIG_BOUNDS[invalidTimer.key].max} seconds.
          </p>
        )}

        {players.length >= 4 && !validation.valid && (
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

      <footer className="safe-bottom shrink-0 border-t border-hairline bg-canvas px-5">
        <div className="flex min-h-12 items-center justify-between gap-2 text-[13px]">
          <span aria-live="polite" className="min-w-0 font-medium tabular-nums text-stone">
            {guests.length === 0 ? 'Waiting for players' : (
              <>
                <span className={everyoneReady ? 'text-[#7dd3a2]' : 'text-bone'}>{readyCount}</span>
                {' '}of {guests.length} ready
              </>
            )}
          </span>
          {isHost ? (
            <button
              type="button"
              onClick={() => void handleTestAudio()}
              className={`tactile-press inline-flex min-h-12 cursor-pointer items-center justify-end gap-1.5 text-right font-medium ${audioUnlocked ? 'text-[#7dd3a2]' : 'text-[#e6c373]'}`}
            >
              <Volume2 size={16} className="shrink-0" aria-hidden="true" />
              {audioUnlocked ? 'Speaker ready' : 'Test speaker audio'}
            </button>
          ) : myReady && (
            <span className="text-right text-stone">
              {everyoneReady ? 'Waiting for the host to start' : 'Waiting for players'}
            </span>
          )}
        </div>
        <div className="grid gap-2.5 pt-2">
          {isHost ? (
            <>
              {startBlocker && (
                <p role="status" className="text-center text-xs text-stone">{startBlocker}</p>
              )}
              <Button
                variant="bone"
                className="disabled:border-hairline disabled:bg-surface disabled:text-stone disabled:opacity-100"
                disabled={startBlocker !== null}
                loading={starting}
                onClick={() => void handleStart()}
              >
                Start game
              </Button>
            </>
          ) : (
            <Button
              variant={myReady ? 'outline' : 'bone'}
              className={myReady ? 'border-[#34604a] bg-[#14251c] text-[#91dfb3] hover:bg-[#1b3125]' : ''}
              aria-pressed={myReady}
              disabled={starting}
              loading={changingReady}
              onClick={() => void toggleReady()}
            >
              {myReady && !changingReady && <Check size={18} strokeWidth={2.5} aria-hidden="true" />}
              {myReady ? 'Mark as not ready' : 'I’m ready'}
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
