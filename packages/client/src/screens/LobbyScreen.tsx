import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Crown,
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
  type VoteVisibility,
} from '@mafia/shared';
import { audioController } from '../audio/audioController.js';
import { wakeLockManager, type WakeLockStatus } from '../audio/wakeLock.js';
import { Button } from '../components/Button.js';
import { RoomQrCode } from '../components/RoomQrCode.js';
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
  const [wakeLockStatus, setWakeLockStatus] = useState<WakeLockStatus>(
    wakeLockManager.getStatus(),
  );

  useEffect(() => wakeLockManager.subscribe(setWakeLockStatus), []);

  const isInsecureHttp =
    typeof window !== 'undefined' && window.isSecureContext === false;
  const wakeLockWarning =
    isInsecureHttp ||
    wakeLockStatus === 'unsupported' ||
    wakeLockStatus === 'denied';
  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${roomCode}`
      : `/?room=${roomCode}`;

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
    if (pendingSave.current || value !== config[key]) timerPatch[key] = value;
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
      if (Object.keys(timerDrafts).length) setTimerDrafts({});
      return Promise.resolve(true);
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

  const handleCopy = async () => {
    setLocalError(null);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const el = document.createElement('textarea');
        el.value = inviteUrl;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        ok = document.execCommand('copy');
        document.body.removeChild(el);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_800);
    } else {
      setLocalError('Copy unavailable here — have friends scan the QR code or enter the room code.');
    }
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
      void audioController.unlockAudio();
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
        <div className="flex items-center justify-between gap-3 border-b border-hairline bg-surface px-4 py-3.5 sm:gap-4 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <p className="text-[13px] text-stone">Room code</p>
            <p className="font-mono mt-0.5 text-[clamp(26px,8.5vw,40px)] leading-none font-semibold tracking-[0.12em] text-bone">
              {roomCode}
            </p>
            <button
              type="button"
              onClick={() => {
                void handleCopy();
              }}
              className="tactile-press mt-2.5 inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-panel border border-control px-3 text-[13px] font-semibold text-ochre hover:bg-hover"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-success-ink" strokeWidth={2} aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy invite link'}
            </button>
          </div>
          <RoomQrCode roomCode={roomCode} url={inviteUrl} />
        </div>

        {/* Lineup & Rules — crisp hierarchy, zero clutter */}
        <section className="border-b border-hairline">
          <div className="px-4 py-4 sm:px-5">
            {players.length < 4 && villagers < 0 ? (
              <p className="text-[13px] text-stone">
                Roles auto-balance once 4 players join.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5 min-[340px]:grid-cols-4 sm:gap-2">
                {(
                  [
                    { label: 'Killers', count: config.killerCount, dot: 'bg-[#d4564a]' },
                    { label: 'Doctor', count: config.doctorCount, dot: 'bg-[#4f9d76]' },
                    { label: 'Police', count: config.policeCount, dot: 'bg-[#e3be75]' },
                    {
                      label: 'Villagers',
                      count: villagers,
                      dot: villagers < 0 ? 'bg-[#ef8d82]' : 'bg-[#8f877b]',
                      invalid: villagers < 0,
                    },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.label}
                    className="rounded-panel border border-hairline bg-surface px-1.5 py-2 text-center"
                  >
                    <p
                      className={`font-mono tabular-nums text-[22px] leading-none font-semibold ${
                        'invalid' in item && item.invalid ? 'text-[#ef8d82]' : 'text-bone'
                      }`}
                    >
                      {item.count}
                    </p>
                    <p className="mt-1.5 flex items-center justify-center gap-1 text-[clamp(9px,2.5vw,10px)] font-semibold tracking-[0.04em] text-stone uppercase">
                      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${item.dot}`} />
                      {item.label}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full border border-hairline bg-[#191815] px-2.5 py-1 text-[11px] font-medium text-stone">
                {config.gameMode === 'CLASSIC' ? 'Classic' : 'Masked'}
              </span>
              <span className="rounded-full border border-hairline bg-[#191815] px-2.5 py-1 text-[11px] font-medium text-stone">
                {config.voteVisibility === 'ANONYMOUS' ? 'Anonymous votes' : 'Votes shown'}
              </span>
              <span className="rounded-full border border-hairline bg-[#191815] px-2.5 py-1 text-[11px] font-medium text-stone">
                {config.tieBreakRule === 'RUNOFF' ? 'Runoff tie' : 'Full revote'}
              </span>
            </div>

            {isHost && !matchesPreset && players.length >= 4 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-ochre/30 bg-[#1a1711] px-3 py-2">
                <p className="text-[12px] text-stone">
                  Recommended:{' '}
                  <span className="font-mono font-semibold text-ochre">
                    {suggested.killerCount}K · {suggested.doctorCount}D · {suggested.policeCount}P
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void patchConfig(suggested);
                  }}
                  className="tactile-press min-h-[44px] shrink-0 cursor-pointer rounded-[6px] border border-ochre/50 bg-ochre/12 px-3 text-[12px] font-semibold text-ochre hover:bg-ochre/22"
                >
                  Apply
                </button>
              </div>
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
                <div className="border-t border-hairline bg-[#161513] px-4 pt-2 pb-5 sm:px-5">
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
                            className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border px-2 py-2 text-center text-[12px] leading-tight font-medium ${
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
                      <p className="mb-1.5 text-[12px] text-stone">Vote visibility</p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['REVEALED', 'Show voters'],
                            ['ANONYMOUS', 'Anonymous'],
                          ] as ReadonlyArray<readonly [VoteVisibility, string]>
                        ).map(([id, lbl]) => (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={config.voteVisibility === id}
                            onClick={() => {
                              void patchConfig({ voteVisibility: id });
                            }}
                            className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border px-2 py-2 text-center text-[12px] leading-tight font-medium ${
                              config.voteVisibility === id
                                ? 'border-bone bg-bone text-canvas'
                                : 'border-edge text-stone'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-[12px] leading-4 text-stone">
                        {config.voteVisibility === 'REVEALED'
                          ? 'Ballots stay secret while voting, then show who voted for whom.'
                          : 'Only vote counts are shown when voting closes.'}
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
                            className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border px-2 py-2 text-center text-[12px] leading-tight font-medium ${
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
                            <span className="block text-[11px] leading-snug text-stone sm:text-[12px]">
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
                  className="animate-fade-up flex min-h-[52px] items-center justify-between gap-2 px-4 py-1.5 sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono tabular-nums w-5 shrink-0 text-[11px] text-dim">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate text-[15px] font-medium text-bone">
                      {p.displayName}
                    </span>
                    {p.isHost && (
                      <Crown
                        className="h-3.5 w-3.5 shrink-0 text-ochre"
                        strokeWidth={2}
                        aria-label="Host"
                      />
                    )}
                    {p.id === me.id && (
                      <span className="shrink-0 rounded-full border border-ochre/30 bg-ochre/10 px-2 py-0.5 text-[10px] font-semibold text-ochre">
                        You
                      </span>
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
                      className={`tactile-press ml-1 min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border px-2.5 text-[12px] font-semibold sm:px-3 ${
                        isConfirm
                          ? 'border-vermilion bg-vermilion text-bone'
                          : 'border-[#5c2520] bg-[#211110] text-[#ef8d82] hover:bg-[#301715]'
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

        {wakeLockWarning && (
          <p className="border-t border-hairline bg-[#191610] px-5 py-2.5 text-[12px] leading-snug text-ochre">
            {isInsecureHttp
              ? 'Open over HTTPS so phones stay awake during night.'
              : 'Screen auto-lock may interrupt night turns — turn off Low Power Mode or set timeout to 2+ min.'}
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

      <footer className="safe-bottom shrink-0 border-t border-hairline bg-canvas px-4 sm:px-5">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-2 gap-y-1 py-1 text-[13px]">
          <div aria-live="polite" className="flex min-w-0 items-center gap-2">
            {guests.length === 0 ? (
              <span className="text-stone">Waiting for players</span>
            ) : (
              <>
                <div className="flex items-center gap-1" aria-hidden="true">
                  {guests.slice(0, 12).map((g) => {
                    const ready = g.isConnected && g.lobbyReady;
                    return (
                      <span
                        key={g.id}
                        className={`h-2.5 w-2.5 rounded-full transition-colors duration-200 ${
                          ready
                            ? 'bg-[#64c794] shadow-[0_0_8px_rgba(100,199,148,0.55)]'
                            : 'border border-edge bg-transparent'
                        }`}
                      />
                    );
                  })}
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                    everyoneReady
                      ? 'border border-[#34604a] bg-[#14251c] text-[#8ee0b2]'
                      : 'border border-ochre/30 bg-[#1a1711] text-ochre'
                  }`}
                >
                  {everyoneReady ? 'All ready' : `${readyCount} / ${guests.length}`}
                </span>
              </>
            )}
          </div>
          {isHost ? (
            <button
              type="button"
              onClick={() => void handleTestAudio()}
              className={`tactile-press inline-flex min-h-12 cursor-pointer items-center justify-end gap-1.5 text-right font-medium ${audioUnlocked ? 'text-[#7dd3a2]' : 'text-[#e6c373]'}`}
            >
              <Volume2 size={16} className="shrink-0" aria-hidden="true" />
              {audioUnlocked ? 'Speaker ready' : 'Test speaker audio'}
            </button>
          ) : (
            <span className={`text-right font-medium ${myReady ? 'text-[#7dd3a2]' : 'text-ochre'}`}>
              {myReady ? 'You’re ready' : 'Holding the game'}
            </span>
          )}
        </div>
        <div className="grid gap-2.5 pt-2">
          {isHost ? (
            <>
              {!audioUnlocked && (
                <p className="text-center text-[11px] text-dim">
                  Pair a Bluetooth speaker in the center so you can keep your phone in your lap.
                </p>
              )}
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
              {!myReady && !changingReady && <Check size={18} strokeWidth={2.5} aria-hidden="true" />}
              {myReady ? 'Hold on (not ready)' : 'I’m ready'}
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
