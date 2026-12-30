import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Crown,
  Minus,
  Plus,
  Settings2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CLIENT_EVENTS,
  CONFIG_BOUNDS,
  getSuggestedPreset,
  validateGameConfig,
  type AudioMode,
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
  { key: 'wakeBufferSec', label: 'Eyes-open delay', hint: 'Pause before night screen lights up' },
  { key: 'nightActionSec', label: 'Night choice', hint: 'Time for night roles to pick' },
  { key: 'discussionSec', label: 'Day discussion', hint: 'Time to talk before voting' },
  { key: 'votingSec', label: 'Voting time', hint: 'Time to cast a vote' },
] as const;
type TimerKey = (typeof timers)[number]['key'];
type TimerDrafts = Partial<Record<TimerKey, string>>;

function getInitial(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : '?';
}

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
  const audioPrefs = useGameStore((s) => s.audioPrefs);
  const setAudioUnlocked = useGameStore((s) => s.setAudioUnlocked);
  const setAudioBlocked = useGameStore((s) => s.setAudioBlocked);
  const setAudioMode = useGameStore((s) => s.setAudioMode);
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
    if (players.length < 4) return 'Need at least 4 players to start.';
    if (!validation.valid || invalidTimer) return 'Check your game rules before starting.';
    if (waitingCount) return `Waiting for ${waitingCount} player${waitingCount === 1 ? '' : 's'} to get ready.`;
    if (!audioUnlocked) return 'Test speaker audio before starting.';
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

  const handleCloseRules = () => {
    void saveTimers();
    setRulesOpen(false);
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
      setLocalError('Copy unavailable — share the room code or QR code.');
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
    const ok = await audioController.testSpeakerAudio();
    setAudioUnlocked(ok);
    setAudioBlocked(!ok);
    if (!ok) {
      setLocalError('Audio blocked by browser — tap again with silent mode off.');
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
    dotClass: string,
  ) => (
    <div className="flex items-center justify-between py-2.5">
      <span className="flex items-center gap-2.5 text-[14px] font-medium text-bone">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotClass}`} />
        {label}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={val <= min}
          onClick={() => onChange(Math.max(min, val - 1))}
          className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-edge bg-surface text-bone hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Minus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <span className="font-mono tabular-nums w-6 text-center text-[15px] font-semibold text-bone">
          {val}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          disabled={val >= max}
          onClick={() => onChange(Math.min(max, val + 1))}
          className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-edge bg-surface text-bone hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const displayedError = localError ?? actionError;
  const emptySlotCount = Math.max(0, 4 - players.length);
  const rulesInvalid = (players.length >= 4 && !validation.valid) || Boolean(invalidTimer);
  const modeLabel = config.gameMode === 'CLASSIC' ? 'Classic' : 'Masked';
  const voteLabel = config.voteVisibility === 'ANONYMOUS' ? 'Anonymous' : 'Votes shown';
  const tieLabel = config.tieBreakRule === 'RUNOFF' ? 'Tie-breaker' : 'Full revote';
  const roleItems = [
    {
      label: config.killerCount === 1 ? 'Killer' : 'Killers',
      count: config.killerCount,
      dotClass: 'bg-[#d46055]',
    },
    {
      label: config.doctorCount === 1 ? 'Doctor' : 'Doctors',
      count: config.doctorCount,
      dotClass: 'bg-[#4f9d76]',
    },
    {
      label: 'Police',
      count: config.policeCount,
      dotClass: 'bg-[#5d8fc9]',
    },
    {
      label: villagers === 1 ? 'Villager' : 'Villagers',
      count: villagers,
      dotClass: 'bg-stone',
    },
  ];
  const rulePills = [
    modeLabel,
    voteLabel,
    tieLabel,
    `${config.discussionSec}s talk`,
    `${config.votingSec}s vote`,
  ];
  const setupCardBody = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-[0.1em] text-dim uppercase">
          Game setup
        </span>
        {isHost ? (
          <span
            className={`inline-flex shrink-0 items-center gap-0.5 text-[12px] font-semibold ${
              rulesInvalid ? 'text-[#ef8d82]' : 'text-ochre'
            }`}
          >
            Edit
            <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </span>
        ) : (
          <span className="rounded-md bg-canvas/80 px-2 py-0.5 text-[11px] font-medium text-stone">
            {modeLabel}
          </span>
        )}
      </div>

      {players.length < 4 && villagers < 0 ? (
        <p className="mt-2.5 text-[13px] font-medium text-stone">
          Roles auto-balance at 4 players
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-4 gap-1 sm:gap-2">
          {roleItems.map((item) => (
            <div key={item.label} className="min-w-0 flex flex-col items-center rounded-xl bg-canvas/55 px-0.5 py-2 text-center sm:px-1">
              <span
                className={`text-[18px] leading-none font-semibold tabular-nums ${
                  rulesInvalid ? 'text-[#ef8d82]' : 'text-bone'
                }`}
              >
                {item.count}
              </span>
              <span className="mt-1.5 inline-flex max-w-full items-center gap-1 text-[10px] leading-none font-medium text-stone sm:text-[11px]">
                <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.dotClass}`} />
                <span className="whitespace-nowrap">{item.label}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-hairline/60 pt-2.5">
        {rulePills.map((pill) => (
          <span
            key={pill}
            className="rounded-md bg-canvas/80 px-2 py-0.5 text-[11px] font-medium text-stone"
          >
            {pill}
          </span>
        ))}
      </div>
    </>
  );

  return (
    <div className="relative flex h-full flex-col bg-canvas">
      {/* Minimal Top Bar */}
      <header className="flex shrink-0 items-center justify-between px-2 py-1.5">
        <button
          type="button"
          disabled={leaving}
          aria-label="Leave room"
          onClick={() => {
            if (leaving) return;
            setLeaving(true);
            void onLeaveRoom().finally(() => setLeaving(false));
          }}
          className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-stone hover:bg-surface hover:text-bone disabled:opacity-45"
        >
          <ArrowLeft className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <span className="text-[12px] font-medium tracking-[0.14em] text-dim uppercase">
          Room
        </span>

        {isHost ? (
          <button
            type="button"
            aria-label="Host controls"
            onClick={onOpenHostMenu}
            className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-stone hover:bg-surface hover:text-bone"
          >
            <Settings2 className="h-[19px] w-[19px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <div className="h-12 w-12" aria-hidden="true" />
        )}
      </header>

      {/* Main Scrollable Content */}
      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 [scroll-padding-block:12px]">
        {/* Hero Room Code */}
        <section className="flex flex-col items-center pt-2 pb-6 text-center">
          <p className="text-[11px] font-medium tracking-[0.18em] text-dim uppercase">
            Room code
          </p>
          <div className="mt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                void handleCopy();
              }}
              aria-label={`Copy invite link for room ${roomCode}`}
              className="tactile-press group inline-flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1 hover:bg-surface/70"
            >
              <span className="font-mono text-[clamp(30px,9.5vw,42px)] leading-none font-semibold tracking-[0.16em] text-bone">
                {roomCode}
              </span>
              {copied ? (
                <Check className="h-4 w-4 shrink-0 text-success-ink" strokeWidth={2.25} aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4 shrink-0 text-dim transition-colors group-hover:text-ochre" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
            <RoomQrCode roomCode={roomCode} url={inviteUrl} compact />
          </div>
          <p
            aria-live="polite"
            className={`mt-1.5 min-h-[16px] text-[12px] font-medium transition-colors ${
              copied ? 'text-success-ink' : 'text-dim'
            }`}
          >
            {copied ? 'Invite link copied' : 'Tap code to copy link'}
          </p>
        </section>

        {/* Game Setup Summary */}
        <section className="mb-6">
          {isHost ? (
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className={`tactile-press block w-full cursor-pointer rounded-2xl border p-3 text-left transition-colors sm:p-3.5 ${
                rulesInvalid
                  ? 'border-[#61241e] bg-[#1a1110]'
                  : 'border-hairline bg-surface/50 hover:border-edge hover:bg-surface/75'
              }`}
            >
              {setupCardBody}
            </button>
          ) : (
            <div className="rounded-2xl border border-hairline/80 bg-surface/40 p-3 sm:p-3.5">
              {setupCardBody}
            </div>
          )}

          {players.length >= 4 && !validation.valid && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#61241e] bg-[#1a1110] px-3.5 py-2">
              <p role="alert" className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-[#ef8d82]">
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{validation.reason}</span>
              </p>
              {isHost && (
                <button
                  type="button"
                  onClick={() => {
                    void patchConfig(suggested);
                  }}
                  className="tactile-press min-h-[36px] shrink-0 cursor-pointer rounded-lg border border-ochre/50 bg-ochre/12 px-2.5 text-[12px] font-semibold text-ochre hover:bg-ochre/22"
                >
                  Auto-balance roles
                </button>
              )}
            </div>
          )}
        </section>

        {/* Player Roster (Social Core) */}
        <section className="pb-4">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-[12px] font-semibold tracking-[0.1em] text-stone uppercase">
              Players
              <span className="ml-1.5 font-mono text-dim">{players.length}/{config.maxPlayers}</span>
            </h2>
            {guests.length > 0 && (
              <span
                aria-live="polite"
                className={`text-[12px] font-medium tabular-nums ${
                  everyoneReady ? 'text-[#7dd3a2]' : 'text-dim'
                }`}
              >
                {everyoneReady ? 'All ready' : `${readyCount}/${guests.length} ready`}
              </span>
            )}
          </div>

          <ul className="divide-y divide-hairline/60 overflow-hidden rounded-2xl border border-hairline/80 bg-surface/40">
            {players.map((p) => {
              const isConfirm = kickConfirm === p.id;
              const isReadyGuest = !p.isHost && p.isConnected && Boolean(p.lobbyReady);
              const avatarClasses = p.isHost
                ? 'border-ochre/50 bg-ochre/12 text-ochre'
                : isReadyGuest
                  ? 'border-[#4f9d76]/55 bg-[#4f9d76]/14 text-[#8ee0b2]'
                  : !p.isConnected
                    ? 'border-ochre/40 bg-ochre/8 text-ochre'
                    : 'border-edge bg-canvas text-stone';

              return (
                <li
                  key={p.id}
                  className="animate-fade-up flex min-h-[60px] items-center justify-between gap-2.5 px-3.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold ${avatarClasses}`}
                    >
                      {getInitial(p.displayName)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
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
                          <span className="shrink-0 text-[12px] text-dim">you</span>
                        )}
                      </div>
                      {!p.isConnected ? (
                        <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ochre">
                          <WifiOff className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          Offline
                        </p>
                      ) : p.isHost ? (
                        <p className="text-[11px] text-dim">Host</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {p.isConnected && p.isAway && (
                      <span className="inline-flex items-center rounded-full border border-ochre/35 bg-[#1e1911] px-2 py-0.5 text-[11px] font-medium text-ochre">
                        Away
                      </span>
                    )}
                    {!p.isHost && p.isConnected && (
                      isReadyGuest ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#14251c] px-2.5 py-1 text-[11px] font-semibold text-[#8ee0b2]">
                          <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />
                          Ready
                        </span>
                      ) : (
                        <span className="px-1.5 text-[12px] text-dim">Waiting</span>
                      )
                    )}

                    {isHost && p.id !== me.id && (
                      <button
                        type="button"
                        aria-label={isConfirm ? `Confirm removing ${p.displayName}` : `Remove ${p.displayName}`}
                        onClick={() => {
                          if (isConfirm) {
                            setKickConfirm(null);
                            void handleKick(p.id);
                          } else {
                            setKickConfirm(p.id);
                          }
                        }}
                        className={`tactile-press flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors ${
                          isConfirm
                            ? 'min-h-[36px] bg-vermilion px-3 text-[12px] font-semibold text-bone'
                            : 'h-10 w-10 text-dim hover:bg-hover hover:text-[#ef8d82]'
                        }`}
                      >
                        {isConfirm ? (
                          'Kick?'
                        ) : (
                          <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}

            {Array.from({ length: emptySlotCount }).map((_, idx) => (
              <li
                key={`empty-${idx}`}
                className="flex min-h-[56px] items-center gap-3 px-3.5 py-2"
              >
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-edge/70 text-[14px] text-dim"
                >
                  +
                </span>
                <span className="text-[13px] text-dim">Waiting for player…</span>
              </li>
            ))}
          </ul>
        </section>

        {invalidTimer && (
          <p role="alert" className="pb-3 text-center text-[12px] text-[#ef8d82]">
            {invalidTimer.label} must be {CONFIG_BOUNDS[invalidTimer.key].min}–{CONFIG_BOUNDS[invalidTimer.key].max}s.
          </p>
        )}

        {wakeLockWarning && (
          <p className="mb-3 rounded-xl border border-ochre/25 bg-[#191610] px-3.5 py-2 text-center text-[12px] leading-snug text-ochre">
            {isInsecureHttp
              ? 'Open over HTTPS so phones stay awake during night.'
              : 'Auto-lock may interrupt night turns — set timeout to 2+ min.'}
          </p>
        )}

        {displayedError && (
          <p
            role="alert"
            className="mb-3 flex items-center justify-center gap-2 text-center text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{displayedError}</span>
          </p>
        )}
      </div>

      {/* Calm Thumb-Zone Footer */}
      <footer className="safe-bottom shrink-0 border-t border-hairline/80 bg-canvas px-5 pt-3">
        {isHost ? (
          <div className="space-y-2.5">
            {!audioUnlocked && (
              <div className="rounded-xl border border-ochre/35 bg-[#1a1711] px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Volume2 className="h-4 w-4 shrink-0 text-ochre" strokeWidth={1.75} aria-hidden="true" />
                    <span className="truncate text-[12px] font-medium text-ochre">
                      Test speaker before starting
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void handleTestAudio();
                    }}
                    className="tactile-press min-h-[38px] shrink-0 cursor-pointer rounded-lg bg-ochre px-3 text-[12px] font-semibold text-canvas hover:bg-bone"
                  >
                    Test audio
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-ochre/20 pt-2">
                  <span className="text-[11.5px] font-medium text-stone">Sound mode</span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-canvas/80 p-0.5">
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
                        className={`tactile-press min-h-[30px] cursor-pointer rounded-md px-2.5 text-[11.5px] transition-colors ${
                          audioPrefs.mode === id
                            ? 'bg-bone font-semibold text-canvas shadow-sm'
                            : 'font-medium text-stone hover:text-bone'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {startBlocker && (audioUnlocked || players.length < 4 || validation.valid === false || waitingCount > 0) && (
              <p role="status" className="text-center text-[12px] text-stone">
                {startBlocker}
              </p>
            )}

            <Button
              variant="bone"
              className="disabled:border-hairline disabled:bg-surface disabled:text-dim disabled:opacity-100"
              disabled={startBlocker !== null}
              loading={starting}
              onClick={() => {
                void handleStart();
              }}
            >
              Start game
            </Button>
          </div>
        ) : (
          <Button
            variant={myReady ? 'outline' : 'bone'}
            className={myReady ? 'border-[#34604a] bg-[#14251c] text-[#91dfb3] hover:bg-[#1b3125]' : ''}
            aria-pressed={myReady}
            disabled={starting}
            loading={changingReady}
            onClick={() => {
              void toggleReady();
            }}
          >
            {!myReady && !changingReady && <Check size={18} strokeWidth={2.5} aria-hidden="true" />}
            {myReady ? 'Ready — tap to pause' : 'I’m ready'}
          </Button>
        )}
      </footer>

      {/* Host Game Rules Bottom Sheet */}
      {isHost && rulesOpen && (
        <div
          className="absolute inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Game rules"
        >
          <div
            onClick={handleCloseRules}
            aria-hidden="true"
            className="absolute inset-0 bg-black/70"
          />

          <div className="animate-sheet-up relative z-10 flex max-h-[min(88dvh,calc(var(--visible-height,100dvh)-16px))] flex-col rounded-t-[24px] border-t border-edge bg-surface">
            {/* Sticky Header */}
            <div className="shrink-0 px-5 pt-3 pb-3 border-b border-hairline/80">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#3f3b35]" aria-hidden="true" />
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-[24px] leading-none tracking-[-0.02em] text-bone">
                  Game rules
                </h2>
                <button
                  type="button"
                  aria-label="Close game rules"
                  onClick={handleCloseRules}
                  className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-hairline/80 bg-canvas/60 text-stone hover:bg-hover hover:text-bone"
                >
                  <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="ledger-scroll min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-4 [scroll-padding-block:16px]">
              {/* Section 1: Roles */}
              <section>
                <div className="mb-2 flex items-center justify-between px-1">
                  <h3 className="text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
                    Roles
                  </h3>
                  {!matchesPreset && players.length >= 4 && (
                    <button
                      type="button"
                      onClick={() => {
                        void patchConfig(suggested);
                      }}
                      className="tactile-press cursor-pointer text-[12px] font-semibold text-ochre hover:text-bone"
                    >
                      Auto-balance
                    </button>
                  )}
                </div>

                <div className="divide-y divide-hairline/60 rounded-2xl border border-hairline/80 bg-canvas/65 px-3.5">
                  {stepper(
                    'Killers',
                    config.killerCount,
                    CONFIG_BOUNDS.killerCount.min,
                    CONFIG_BOUNDS.killerCount.max,
                    (killerCount) => {
                      void patchConfig({ killerCount });
                    },
                    'bg-[#d46055]',
                  )}
                  {stepper(
                    'Doctors',
                    config.doctorCount,
                    CONFIG_BOUNDS.doctorCount.min,
                    CONFIG_BOUNDS.doctorCount.max,
                    (doctorCount) => {
                      void patchConfig({ doctorCount });
                    },
                    'bg-[#4f9d76]',
                  )}
                  {stepper(
                    'Police',
                    config.policeCount,
                    CONFIG_BOUNDS.policeCount.min,
                    CONFIG_BOUNDS.policeCount.max,
                    (policeCount) => {
                      void patchConfig({ policeCount });
                    },
                    'bg-[#5d8fc9]',
                  )}

                  <div className="flex items-center justify-between py-3">
                    <div className="min-w-0">
                      <span className="flex items-center gap-2.5 text-[14px] font-medium text-bone">
                        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-stone" />
                        Villagers
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-dim uppercase">
                          Auto
                        </span>
                      </span>
                      {villagers < 0 && (
                        <p role="alert" className="mt-1 pl-[18px] text-[11px] font-medium text-[#ef8d82]">
                          Too many special roles
                        </p>
                      )}
                    </div>
                    <span
                      className={`font-mono tabular-nums mr-1 text-[16px] font-semibold ${
                        villagers < 0 ? 'text-[#ef8d82]' : 'text-bone'
                      }`}
                    >
                      {villagers}
                    </span>
                  </div>
                </div>
              </section>

              {/* Section 2: Rules */}
              <section>
                <h3 className="mb-2 px-1 text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
                  Rules
                </h3>

                <div className="divide-y divide-hairline/60 rounded-2xl border border-hairline/80 bg-canvas/65 px-3.5">
                  <div className="py-3.5">
                    <p className="mb-2 text-[13px] font-medium text-bone">Reveal on elimination</p>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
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
                          className={`tactile-press min-h-[38px] cursor-pointer rounded-lg px-2 text-[13px] transition-colors ${
                            config.gameMode === id
                              ? 'bg-bone font-semibold text-canvas shadow-sm'
                              : 'font-medium text-stone hover:text-bone'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <p aria-live="polite" className="mt-1.5 text-[11.5px] text-dim">
                      {config.gameMode === 'MASKED'
                        ? 'All roles stay hidden until game over.'
                        : 'Only voted-out Killers are revealed.'}
                    </p>
                  </div>

                  <div className="py-3.5">
                    <p className="mb-2 text-[13px] font-medium text-bone">Vote visibility</p>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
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
                          className={`tactile-press min-h-[38px] cursor-pointer rounded-lg px-2 text-[13px] transition-colors ${
                            config.voteVisibility === id
                              ? 'bg-bone font-semibold text-canvas shadow-sm'
                              : 'font-medium text-stone hover:text-bone'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="py-3.5">
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <p className="text-[13px] font-medium text-bone">On vote tie</p>
                      <span className="text-[11px] text-dim">Skip stays enabled</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
                      {(
                        [
                          ['RUNOFF', 'Tie-breaker'],
                          ['FULL_REVOTE', 'Full revote'],
                        ] as ReadonlyArray<readonly [TieBreakRule, string]>
                      ).map(([id, lbl]) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={config.tieBreakRule === id}
                          onClick={() => {
                            void patchConfig({ tieBreakRule: id });
                          }}
                          className={`tactile-press min-h-[38px] cursor-pointer rounded-lg px-2 text-[13px] transition-colors ${
                            config.tieBreakRule === id
                              ? 'bg-bone font-semibold text-canvas shadow-sm'
                              : 'font-medium text-stone hover:text-bone'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Section 3: Timers */}
              <section>
                <h3 className="mb-2 px-1 text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
                  Timers
                </h3>

                <div
                  className="divide-y divide-hairline/60 rounded-2xl border border-hairline/80 bg-canvas/65 px-3.5"
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) void saveTimers();
                  }}
                >
                  {timers.map(({ key, label, hint }) => {
                    const { min, max } = CONFIG_BOUNDS[key];
                    const isInvalid = invalidTimer?.key === key;
                    return (
                      <label
                        key={key}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <span className="block text-[14px] font-medium leading-snug text-bone">
                            {label}
                          </span>
                          <span
                            className={`mt-0.5 block text-[11.5px] leading-snug ${
                              isInvalid ? 'text-[#ef8d82]' : 'text-dim'
                            }`}
                          >
                            {isInvalid ? `Enter ${min}–${max} seconds` : hint}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <input
                            type="text"
                            inputMode="numeric"
                            enterKeyHint="done"
                            data-keep-input-visible
                            pattern="[0-9]*"
                            aria-label={`${label} (seconds)`}
                            aria-invalid={isInvalid}
                            disabled={starting}
                            value={timerDrafts[key] ?? String(config[key])}
                            onChange={(event) => {
                              const raw = event.target.value;
                              setTimerDrafts((prev) => ({ ...prev, [key]: raw }));
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') event.currentTarget.blur();
                            }}
                            className="font-mono tabular-nums min-h-[40px] w-[68px] rounded-lg border border-edge bg-surface text-center text-[15px] font-medium text-bone outline-none focus:border-bone focus:ring-1 focus:ring-bone aria-invalid:border-[#ef8d82] aria-invalid:text-[#ef8d82]"
                          />
                          <span className="text-[12px] text-dim">s</span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </section>

              {/* Section 4: Sound */}
              <section className="pb-1">
                <h3 className="mb-2 px-1 text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
                  Sound
                </h3>

                <div className="rounded-2xl border border-hairline/80 bg-canvas/65 px-3.5 py-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-[13px] font-medium text-bone">Sound mode</p>
                    <button
                      type="button"
                      onClick={() => {
                        void handleTestAudio();
                      }}
                      className="tactile-press cursor-pointer text-[12px] font-semibold text-ochre hover:text-bone"
                    >
                      Test speaker
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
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
                        className={`tactile-press min-h-[38px] cursor-pointer rounded-lg px-2 text-[13px] transition-colors ${
                          audioPrefs.mode === id
                            ? 'bg-bone font-semibold text-canvas shadow-sm'
                            : 'font-medium text-stone hover:text-bone'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <p aria-live="polite" className="mt-1.5 text-[11.5px] text-dim">
                    {audioPrefs.mode === 'FUNNY'
                      ? 'Funny audio plays when checking the speaker before starting.'
                      : 'Standard Godfather sound cues.'}
                  </p>
                </div>
              </section>
            </div>

            {/* Sticky Footer */}
            <div className="safe-bottom shrink-0 border-t border-hairline/80 bg-surface px-5 pt-3">
              <Button variant="bone" onClick={handleCloseRules}>
                Done
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
