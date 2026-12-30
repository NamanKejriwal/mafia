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
    const ok = await audioController.unlockAudio();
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
      <span className="flex items-center gap-2.5 text-[15px] font-medium text-bone">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotClass}`} />
        {label}
      </span>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={val <= min}
          onClick={() => onChange(Math.max(min, val - 1))}
          className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-edge bg-canvas text-bone hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Minus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <span className="font-mono tabular-nums w-6 text-center text-[16px] font-semibold text-bone">
          {val}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          disabled={val >= max}
          onClick={() => onChange(Math.min(max, val + 1))}
          className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-edge bg-canvas text-bone hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const displayedError = localError ?? actionError;
  const emptySlotCount = Math.max(0, 4 - players.length);
  const rulesInvalid = (players.length >= 4 && !validation.valid) || Boolean(invalidTimer);
  const compactRoleLine =
    players.length < 4 && villagers < 0
      ? 'Auto-balances at 4 players'
      : `${config.killerCount}K · ${config.doctorCount}D · ${config.policeCount}P · ${villagers}V`;
  const modeLabel = config.gameMode === 'CLASSIC' ? 'Classic' : 'Masked';
  const voteLabel = config.voteVisibility === 'ANONYMOUS' ? 'Anonymous' : 'Votes shown';
  const tieLabel = config.tieBreakRule === 'RUNOFF' ? 'Runoff' : 'Full revote';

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

        {/* Compact Single-Row Setup Summary */}
        <section className="mb-6">
          {isHost ? (
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className={`tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-left transition-colors ${
                rulesInvalid
                  ? 'border-[#61241e] bg-[#1a1110]'
                  : 'border-hairline bg-surface/65 hover:border-edge hover:bg-surface'
              }`}
            >
              <div className="min-w-0">
                <p className={`text-[12px] leading-snug font-medium sm:text-[13px] ${rulesInvalid ? 'text-[#ef8d82]' : 'text-bone'}`}>
                  <span className="font-mono whitespace-nowrap">{compactRoleLine}</span>
                  <span className="font-sans text-dim"> · {modeLabel}</span>
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-stone">
                  {voteLabel} · {tieLabel} · {config.discussionSec}s/{config.votingSec}s
                </p>
              </div>
              <span className={`inline-flex shrink-0 items-center gap-0.5 text-[12px] font-semibold ${rulesInvalid ? 'text-[#ef8d82]' : 'text-ochre'}`}>
                Rules
                <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-xl border border-hairline/80 bg-surface/40 px-3.5 py-2.5 text-center text-[12px] text-stone">
              <span className="font-mono font-medium text-bone">{compactRoleLine}</span>
              <span className="text-dim">·</span>
              <span>{modeLabel}</span>
              <span className="text-dim">·</span>
              <span>{voteLabel}</span>
              <span className="text-dim">·</span>
              <span>{tieLabel}</span>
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
                  Use {suggested.killerCount}K·{suggested.doctorCount}D·{suggested.policeCount}P
                </button>
              )}
            </div>
          )}
        </section>

        {/* Player Roster (Social Core) */}
        <section className="pb-4">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-[12px] font-semibold tracking-[0.1em] text-stone uppercase">
              Players · {players.length}/{config.maxPlayers}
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
              <div className="flex items-center justify-between gap-2 rounded-xl border border-ochre/35 bg-[#1a1711] px-3 py-1.5">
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

          <div className="animate-sheet-up ledger-scroll safe-bottom relative z-10 max-h-[86dvh] overflow-y-auto rounded-t-[20px] border-t border-edge bg-surface px-5 pt-3">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#3f3b35]" aria-hidden="true" />

            <div className="mb-3 flex items-center justify-between border-b border-hairline pb-3">
              <div>
                <h2 className="font-display text-[28px] leading-none tracking-[-0.02em] text-bone">
                  Game rules
                </h2>
                <p className={`mt-1 font-mono text-[12px] ${villagers < 0 ? 'text-[#ef8d82]' : 'text-stone'}`}>
                  {villagers < 0
                    ? `${Math.abs(villagers)} too many special roles`
                    : `${villagers} villager${villagers === 1 ? '' : 's'} in this setup`}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close game rules"
                onClick={handleCloseRules}
                className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-stone hover:bg-hover hover:text-bone"
              >
                <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            {!matchesPreset && players.length >= 4 && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-ochre/30 bg-[#1a1711] px-3 py-2">
                <p className="text-[12px] text-stone">
                  Suggested:{' '}
                  <span className="font-mono font-semibold text-ochre">
                    {suggested.killerCount}K · {suggested.doctorCount}D · {suggested.policeCount}P
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void patchConfig(suggested);
                  }}
                  className="tactile-press min-h-[36px] shrink-0 cursor-pointer rounded-lg border border-ochre/50 bg-ochre/12 px-3 text-[12px] font-semibold text-ochre hover:bg-ochre/22"
                >
                  Apply
                </button>
              </div>
            )}

            <div className="divide-y divide-hairline">
              {stepper(
                'Killers',
                config.killerCount,
                CONFIG_BOUNDS.killerCount.min,
                CONFIG_BOUNDS.killerCount.max,
                (killerCount) => {
                  void patchConfig({ killerCount });
                },
                'bg-[#d4564a]',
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
                'bg-[#e3be75]',
              )}
            </div>

            <div className="mt-4 space-y-4 border-t border-hairline pt-4">
              <div>
                <p className="mb-1.5 text-[12px] font-medium text-stone">Reveal on elimination</p>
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
                      className={`tactile-press min-h-[46px] cursor-pointer rounded-panel border px-2 py-2 text-center text-[13px] font-medium ${
                        config.gameMode === id
                          ? 'border-bone bg-bone text-canvas'
                          : 'border-edge bg-canvas text-stone'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <p aria-live="polite" className="mt-1.5 text-[12px] text-dim">
                  {config.gameMode === 'MASKED'
                    ? 'All roles stay hidden until game over.'
                    : 'Only voted-out Killers are revealed.'}
                </p>
              </div>

              <div>
                <p className="mb-1.5 text-[12px] font-medium text-stone">Vote visibility</p>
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
                      className={`tactile-press min-h-[46px] cursor-pointer rounded-panel border px-2 py-2 text-center text-[13px] font-medium ${
                        config.voteVisibility === id
                          ? 'border-bone bg-bone text-canvas'
                          : 'border-edge bg-canvas text-stone'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[12px] font-medium text-stone">
                  On vote tie <span className="text-dim">(Skip stays enabled)</span>
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['RUNOFF', 'Runoff'],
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
                      className={`tactile-press min-h-[46px] cursor-pointer rounded-panel border px-2 py-2 text-center text-[13px] font-medium ${
                        config.tieBreakRule === id
                          ? 'border-bone bg-bone text-canvas'
                          : 'border-edge bg-canvas text-stone'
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
                      className="rounded-panel border border-edge bg-canvas p-2.5 text-center"
                    >
                      <span className="block text-[11px] leading-snug text-stone">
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
                        className="font-mono tabular-nums mt-1 min-h-[44px] w-full rounded-md bg-surface text-center text-[16px] font-medium text-bone outline-none focus:ring-1 focus:ring-bone aria-invalid:text-[#ef8d82]"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="mt-5">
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
