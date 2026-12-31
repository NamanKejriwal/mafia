import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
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
  SlidersHorizontal,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CLIENT_EVENTS,
  CONFIG_BOUNDS,
  JESTER_MIN_PLAYERS,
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
import { BottomSheet } from '../components/BottomSheet.js';
import { Button } from '../components/Button.js';
import { prefersReducedMotion, shouldPlayMotionOnce } from '../components/motion.js';
import { RoomQrCode } from '../components/RoomQrCode.js';
import { getVillagersDisplayState } from './lobbyVillagers.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

gsap.registerPlugin(useGSAP);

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
  const serverMyReady = players.some((p) => p.id === me.id && p.isConnected && p.lobbyReady);
  const scopeRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      if (!shouldPlayMotionOnce(`lobby-enter:${roomCode}`)) return;

      const tl = gsap.timeline();
      tl.fromTo(
        '.lobby-code-stage',
        { clipPath: 'inset(0 0 100% 0)', y: 8 },
        {
          clipPath: 'inset(0 0 0% 0)',
          y: 0,
          duration: 0.28,
          ease: 'power3.out',
          clearProps: 'transform,clipPath',
        },
        0,
      )
        .fromTo(
          '.lobby-setup-stage',
          { y: 10, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.26, ease: 'power2.out' },
          0.08,
        )
        .fromTo(
          '.lobby-roster-stage',
          { y: 8, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.24, ease: 'power2.out' },
          0.12,
        );
    },
    { scope: scopeRef, dependencies: [roomCode] },
  );

  const [optimisticReady, setOptimisticReady] = useState<boolean | null>(null);
  const myReady = optimisticReady ?? serverMyReady;
  const [changingReady, setChangingReady] = useState(false);

  const audioUnlocked = useGameStore((s) => s.audioUnlocked);
  const audioPrefs = useGameStore((s) => s.audioPrefs);
  const setAudioMode = useGameStore((s) => s.setAudioMode);
  const setAudioUnlocked = useGameStore((s) => s.setAudioUnlocked);
  const setAudioBlocked = useGameStore((s) => s.setAudioBlocked);
  const actionError = useGameStore((s) => s.actionError);
  const setActionError = useGameStore((s) => s.setActionError);
  const dismissedJesterNoticeAt = useGameStore((s) => s.dismissedJesterNoticeAt);
  const dismissJesterNotice = useGameStore((s) => s.dismissJesterNotice);

  const [rulesOpen, setRulesOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [kickConfirm, setKickConfirm] = useState<string | null>(null);
  const [kickingId, setKickingId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [balanceUndo, setBalanceUndo] = useState<{
    killerCount: number;
    doctorCount: number;
    policeCount: number;
  } | null>(null);
  const [wakeLockStatus, setWakeLockStatus] = useState<WakeLockStatus>(
    wakeLockManager.getStatus(),
  );

  useEffect(() => wakeLockManager.subscribe(setWakeLockStatus), []);

  useEffect(() => {
    if (optimisticReady !== null && serverMyReady === optimisticReady) {
      setOptimisticReady(null);
    }
  }, [serverMyReady, optimisticReady]);

  useEffect(() => {
    if (!balanceUndo) return undefined;
    const t = window.setTimeout(() => setBalanceUndo(null), 5_000);
    return () => window.clearTimeout(t);
  }, [balanceUndo]);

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
  const configBusyRef = useRef(false);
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

  const jesterAutoDisabledAt = snapshot.jesterAutoDisabledAt ?? null;
  const showJesterAutoDisabledNotice =
    isHost &&
    jesterAutoDisabledAt !== null &&
    jesterAutoDisabledAt !== dismissedJesterNoticeAt;

  const suggested = getSuggestedPreset(players.length);
  const villagersState = getVillagersDisplayState(
    players.length,
    config.killerCount,
    config.doctorCount,
    config.policeCount,
    config.jesterEnabled,
  );
  const villagers = villagersState.rawCount;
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
    if (configBusyRef.current) return false;
    configBusyRef.current = true;
    setLocalError(null);
    setActionError(null);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_CONFIG_UPDATE, patch);
      if (!res.ok) {
        setLocalError(formatErrorCode(res.code, res.message));
      }
      return res.ok;
    } finally {
      configBusyRef.current = false;
    }
  };

  const handleAutoBalance = async () => {
    const prev = {
      killerCount: config.killerCount,
      doctorCount: config.doctorCount,
      policeCount: config.policeCount,
    };
    const ok = await patchConfig(suggested);
    if (ok) {
      setBalanceUndo(prev);
    }
  };

  const handleUndoBalance = async () => {
    if (!balanceUndo) return;
    const restore = balanceUndo;
    setBalanceUndo(null);
    await patchConfig(restore);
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
        if (ok) setTimerDrafts((current) => (current === timerDrafts ? {} : current));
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
    if (kickingId) return;
    setKickingId(playerId);
    setLocalError(null);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_KICK, { targetPlayerId: playerId });
      if (!res.ok) {
        setLocalError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setKickingId(null);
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
    const nextReady = !myReady;
    setOptimisticReady(nextReady);
    setChangingReady(true);
    setLocalError(null);
    setActionError(null);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_READY, { ready: nextReady });
      if (!res.ok) {
        setOptimisticReady(null);
        setLocalError(formatErrorCode(res.code, res.message));
      }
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
    <div className="flex items-center justify-between py-3">
      <span className="flex items-center gap-2.5 text-[15px] font-medium text-bone">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotClass}`} />
        {label}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={val <= min}
          onClick={() => onChange(Math.max(min, val - 1))}
          className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-edge bg-canvas text-bone hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Minus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <span className="font-mono tabular-nums w-7 text-center text-[15px] font-semibold text-bone">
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
  const modeLabel = config.gameMode === 'CLASSIC' ? 'Classic' : 'Masked';
  const voteLabel = config.voteVisibility === 'ANONYMOUS' ? 'Anonymous' : 'Votes shown';
  const tieLabel = config.tieBreakRule === 'RUNOFF' ? 'Tie-breaker' : 'Full revote';
  const soundSuffix = audioPrefs.mode === 'FUNNY' ? ', funny audio' : '';
  const rulesSummary = `${modeLabel}, ${voteLabel.toLowerCase()}, ${tieLabel.toLowerCase()}, ${config.discussionSec}s talk, ${config.votingSec}s vote${soundSuffix}`;

  const roleItems = [
    {
      label: config.killerCount === 1 ? 'Killer' : 'Killers',
      count: config.killerCount,
      dotClass: 'bg-vermilion',
    },
    {
      label: config.doctorCount === 1 ? 'Doctor' : 'Doctors',
      count: config.doctorCount,
      dotClass: 'bg-sage',
    },
    {
      label: 'Police',
      count: config.policeCount,
      dotClass: 'bg-ochre',
    },
    ...(config.jesterEnabled
      ? [
          {
            label: 'Jester',
            count: 1,
            dotClass: 'bg-jester',
          },
        ]
      : []),
    {
      label: villagers === 1 ? 'Villager' : 'Villagers',
      count: villagers,
      dotClass: 'bg-stone',
    },
  ];

  const setupSummaryBody = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
          Game setup
        </span>
      </div>

      {villagersState.isPendingMinimumPlayers ? (
        <p className="mt-3 text-[13px] font-medium text-stone">
          Roles balance automatically at 4 players.
        </p>
      ) : (
        <div className={`mt-3 grid ${config.jesterEnabled ? 'grid-cols-3 gap-x-3 gap-y-3' : 'grid-cols-2 gap-x-3 gap-y-3 min-[360px]:grid-cols-4 min-[360px]:gap-2'}`}>
          {roleItems.map((item) => (
            <div key={item.label} className="min-w-0 text-left">
              <span
                className={`block font-mono tabular-nums text-[20px] leading-none font-semibold ${
                  rulesInvalid ? 'text-danger-ink' : 'text-bone'
                }`}
              >
                {item.count}
              </span>
              <span className="mt-1.5 inline-flex max-w-full items-center gap-1.5 text-[12px] leading-none font-medium text-stone">
                <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.dotClass}`} />
                <span className="truncate">{item.label}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <p className="mt-3 border-t border-hairline pt-2.5 text-left text-[12px] leading-snug text-stone">
        {rulesSummary}
      </p>

      {isHost && (
        <span
          className={`mt-3 flex min-h-[44px] w-full items-center justify-between border-t border-hairline pt-2.5 text-[14px] font-semibold ${
            rulesInvalid ? 'text-danger-ink' : 'text-bone'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal
              className={`h-4 w-4 shrink-0 ${rulesInvalid ? 'text-danger-ink' : 'text-ochre'}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {rulesInvalid ? 'Fix rules' : 'Customize rules'}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-stone" strokeWidth={2} aria-hidden="true" />
        </span>
      )}
    </>
  );

  return (
    <div ref={scopeRef} className="relative flex h-full flex-col bg-canvas">
      {/* Minimal Top Bar */}
      <header className="flex shrink-0 items-center justify-between px-2 py-2">
        <button
          type="button"
          disabled={leaving}
          aria-label="Leave room"
          onClick={() => {
            if (leaving) return;
            setLeaving(true);
            void onLeaveRoom().finally(() => setLeaving(false));
          }}
          className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-stone hover:bg-surface hover:text-bone disabled:opacity-45"
        >
          <ArrowLeft className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        {isHost ? (
          <button
            type="button"
            aria-label="Host controls"
            onClick={onOpenHostMenu}
            className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
          >
            <Settings2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <div className="h-11 w-11" aria-hidden="true" />
        )}
      </header>

      {/* Main Scrollable Content */}
      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 [scroll-padding-block:12px]">
        <h1 className="sr-only">Room {roomCode} lobby</h1>
        {/* Hero Room Code */}
        <section className="lobby-code-stage flex flex-col items-center pt-2 pb-6 text-center">
          <p className="text-[12px] font-semibold tracking-[0.1em] text-dim uppercase">
            Room code
          </p>
          <div className="mt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                void handleCopy();
              }}
              aria-label={`Copy invite link for room ${roomCode}`}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-panel px-2 hover:bg-surface"
            >
              <span className="font-mono tabular-nums text-[clamp(30px,9.5vw,40px)] leading-none font-semibold tracking-[0.14em] text-bone">
                {roomCode}
              </span>
              {copied ? (
                <Check
                  key="copied-yes"
                  className="icon-morph h-5 w-5 shrink-0 text-success-ink"
                  strokeWidth={2.25}
                  aria-hidden="true"
                />
              ) : (
                <Copy
                  key="copied-no"
                  className="icon-morph h-4 w-4 shrink-0 text-dim"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
            </button>
            <RoomQrCode roomCode={roomCode} url={inviteUrl} compact />
          </div>
          <p
            aria-live="polite"
            className={`mt-1 text-[12px] font-medium ${copied ? 'text-success-ink' : 'text-dim'}`}
          >
            {copied ? 'Invite link copied' : 'Tap code to copy invite link'}
          </p>
        </section>

        {/* Flat Game Setup Summary (no nested mini-cards or rule pill soup) */}
        <section className="lobby-setup-stage">
          {isHost ? (
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className={`tactile-press block w-full cursor-pointer rounded-[16px] border p-4 text-left ${
                rulesInvalid
                  ? 'border-danger-border bg-danger-surface'
                  : 'border-hairline bg-surface hover:border-edge'
              }`}
            >
              {setupSummaryBody}
            </button>
          ) : (
            <div className="rounded-[16px] border border-hairline bg-surface p-4">
              {setupSummaryBody}
            </div>
          )}

          {players.length >= 4 && !validation.valid && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-panel border border-danger-border bg-danger-surface px-4 py-2">
              <p role="alert" className="flex min-w-0 flex-1 items-center gap-2 text-[12px] font-medium text-danger-ink">
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="min-w-0 break-words">{validation.reason}</span>
              </p>
              {isHost && (
                <button
                  type="button"
                  onClick={() => {
                    void handleAutoBalance();
                  }}
                  className="tactile-press min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border border-ochre-border bg-ochre-surface px-3 text-[13px] font-semibold whitespace-nowrap text-ochre"
                >
                  Auto-balance
                </button>
              )}
            </div>
          )}

          {balanceUndo && isHost && (
            <div
              role="status"
              className="animate-fade-up mt-2 flex items-center justify-between gap-2 rounded-panel border border-hairline bg-surface px-4 py-2 text-[13px] text-stone"
            >
              <span>Roles balanced for {players.length} players.</span>
              <button
                type="button"
                onClick={() => {
                  void handleUndoBalance();
                }}
                className="tactile-press min-h-[44px] shrink-0 cursor-pointer px-2 text-[13px] font-semibold text-ochre hover:text-bone"
              >
                Undo
              </button>
            </div>
          )}

          {showJesterAutoDisabledNotice && jesterAutoDisabledAt !== null && (
            <div
              role="status"
              className="animate-fade-up mt-2 flex items-center justify-between gap-2 rounded-panel border border-jester-border bg-jester-surface px-4 py-2 text-[13px] text-jester-ink"
            >
              <span className="min-w-0 flex-1 break-words">
                Jester was automatically turned off because the room dropped below 7 players.
              </span>
              <button
                type="button"
                onClick={() => dismissJesterNotice(jesterAutoDisabledAt)}
                className="tactile-press min-h-[44px] shrink-0 cursor-pointer px-2 text-[13px] font-semibold text-bone hover:text-jester-ink"
              >
                Dismiss
              </button>
            </div>
          )}
        </section>

        {/* Player Roster (uniform 24px space above section header) */}
        <section className="mt-6">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
              Players
              <span className="font-mono tabular-nums ml-2 text-stone">
                {players.length}/{config.maxPlayers}
              </span>
            </h2>
            {guests.length > 0 && (
              <span
                key={everyoneReady ? 'ready-all' : 'ready-wait'}
                aria-live="polite"
                className={`tabular-nums text-[12px] font-semibold ${
                  everyoneReady ? 'tactile-pop inline-block text-success-ink' : 'text-dim'
                }`}
              >
                {everyoneReady ? 'All ready' : `${readyCount}/${guests.length} ready`}
              </span>
            )}
          </div>

          <ul className="lobby-roster-stage divide-y divide-hairline overflow-hidden rounded-[16px] border border-hairline bg-surface">
            {players.map((p) => {
              const isConfirm = kickConfirm === p.id;
              const isReadyGuest = !p.isHost && p.isConnected && Boolean(p.lobbyReady);
              const avatarClasses = p.isHost
                ? 'border-ochre-border bg-ochre-surface text-ochre'
                : isReadyGuest
                  ? 'border-success-border bg-success-surface text-success-ink'
                  : !p.isConnected
                    ? 'border-ochre-border bg-ochre-surface text-ochre'
                    : 'border-edge bg-canvas text-stone';

              return (
                <li
                  key={p.id}
                  className="animate-fade-up flex min-h-[60px] items-center justify-between gap-2 px-4 py-2"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold ${avatarClasses}`}
                    >
                      {getInitial(p.displayName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="break-words text-[15px] leading-snug font-medium text-bone">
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
                          <span className="text-[12px] text-dim">(you)</span>
                        )}
                      </div>
                      {!p.isConnected && (
                        <p className="inline-flex items-center gap-1 text-[12px] font-medium text-ochre">
                          <WifiOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          Offline
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {p.isConnected && p.isAway && (
                      <span className="text-[12px] font-medium text-ochre mr-1">
                        Away
                      </span>
                    )}
                    {!p.isHost && p.isConnected && (
                      isReadyGuest ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-success-surface px-2.5 py-1 text-[12px] font-semibold text-success-ink">
                          <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
                          Ready
                        </span>
                      ) : (
                        <span className="px-1.5 text-[12px] text-dim">Waiting</span>
                      )
                    )}

                    {isHost && p.id !== me.id && (
                      <button
                        type="button"
                        disabled={kickingId !== null}
                        aria-label={
                          isConfirm
                            ? `Confirm removing ${p.displayName}`
                            : `Remove ${p.displayName}`
                        }
                        onClick={() => {
                          if (isConfirm) {
                            setKickConfirm(null);
                            void handleKick(p.id);
                          } else {
                            setKickConfirm(p.id);
                          }
                        }}
                        className={`tactile-press flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full disabled:opacity-45 ${
                          isConfirm
                            ? 'bg-vermilion px-3 text-[12px] font-semibold whitespace-nowrap text-bone'
                            : 'w-11 text-dim hover:bg-hover hover:text-danger-ink'
                        }`}
                      >
                        {isConfirm ? (
                          <span key="kick-text" className="icon-morph">
                            Kick?
                          </span>
                        ) : (
                          <X key="kick-icon" className="icon-morph h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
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
                className="flex min-h-[56px] items-center gap-3 px-4 py-2"
              >
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-edge text-[15px] text-dim"
                >
                  +
                </span>
                <span className="text-[13px] text-dim">Waiting for player…</span>
              </li>
            ))}
          </ul>
        </section>

        {invalidTimer && (
          <p role="alert" className="mt-4 text-center text-[12px] text-danger-ink">
            {invalidTimer.label} must be {CONFIG_BOUNDS[invalidTimer.key].min}–{CONFIG_BOUNDS[invalidTimer.key].max}s.
          </p>
        )}

        {wakeLockWarning && (
          <p className="mt-4 rounded-panel border border-ochre-border bg-ochre-surface px-4 py-2 text-left text-[12px] leading-snug text-ochre">
            {isInsecureHttp
              ? 'Open over HTTPS so phones stay awake during night.'
              : 'Auto-lock may interrupt night turns — set screen timeout to 2+ minutes.'}
          </p>
        )}

        {displayedError && (
          <p
            role="alert"
            className="mt-4 flex items-center gap-2 text-[13px] font-medium text-danger-ink"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words">{displayedError}</span>
          </p>
        )}
      </div>

      {/* Thumb-Zone Footer */}
      <footer className="safe-bottom shrink-0 border-t border-hairline bg-canvas px-4 pt-3">
        {isHost ? (
          <div className="space-y-2">
            {!audioUnlocked && (
              <div className="flex items-center justify-between gap-2 rounded-panel border border-ochre-border bg-ochre-surface px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Volume2 className="h-4 w-4 shrink-0 text-ochre" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate text-[13px] font-medium text-ochre">
                    Test speaker first
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void handleTestAudio();
                  }}
                  className="tactile-press min-h-[44px] shrink-0 cursor-pointer rounded-[8px] bg-ochre px-4 text-[13px] font-semibold whitespace-nowrap text-canvas hover:bg-bone"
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
            variant={myReady ? 'sage' : 'bone'}
            aria-pressed={myReady}
            disabled={starting}
            loading={changingReady}
            onClick={() => {
              void toggleReady();
            }}
          >
            {!myReady && !changingReady && (
              <Check className="mr-1 inline-block h-4 w-4 align-[-2px]" strokeWidth={2.5} aria-hidden="true" />
            )}
            {myReady ? 'Ready — tap to wait' : 'I’m ready'}
          </Button>
        )}
      </footer>

      {/* Host Game Rules Bottom Sheet (spacing-grouped, swipe-to-dismiss, Escape, popstate) */}
      {isHost && (
        <BottomSheet
          open={rulesOpen}
          onClose={handleCloseRules}
          ariaLabel="Game setup"
          title="Game setup"
          closeLabel="Close game setup"
          bodyClassName="space-y-6"
          footer={
            <Button variant="bone" onClick={handleCloseRules}>
              Done
            </Button>
          }
        >
          {/* Section 1: Roles */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
                Roles
              </h3>
              {!matchesPreset && players.length >= 4 && (
                <button
                  type="button"
                  onClick={() => {
                    void handleAutoBalance();
                  }}
                  className="tactile-press min-h-[44px] cursor-pointer px-2 text-[13px] font-semibold text-ochre hover:text-bone"
                >
                  Auto-balance
                </button>
              )}
            </div>

            <div className="divide-y divide-hairline">
              {stepper(
                'Killers',
                config.killerCount,
                CONFIG_BOUNDS.killerCount.min,
                CONFIG_BOUNDS.killerCount.max,
                (killerCount) => {
                  void patchConfig({ killerCount });
                },
                'bg-vermilion',
              )}
              {stepper(
                'Doctors',
                config.doctorCount,
                CONFIG_BOUNDS.doctorCount.min,
                CONFIG_BOUNDS.doctorCount.max,
                (doctorCount) => {
                  void patchConfig({ doctorCount });
                },
                'bg-sage',
              )}
              {stepper(
                'Police',
                config.policeCount,
                CONFIG_BOUNDS.policeCount.min,
                CONFIG_BOUNDS.policeCount.max,
                (policeCount) => {
                  void patchConfig({ policeCount });
                },
                'bg-ochre',
              )}

              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <span className="flex items-center gap-2.5 text-[15px] font-medium text-bone">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-jester" />
                    Jester
                  </span>
                  <p className="mt-1 pl-[18px] text-[12px] text-dim">
                    Available with 7+ players.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.jesterEnabled}
                  aria-label="Jester"
                  disabled={players.length < JESTER_MIN_PLAYERS}
                  onClick={() => {
                    void patchConfig({ jesterEnabled: !config.jesterEnabled });
                  }}
                  className={`tactile-press flex min-h-[44px] min-w-[76px] shrink-0 cursor-pointer items-center justify-center rounded-full border px-4 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    config.jesterEnabled
                      ? 'border-jester-border bg-jester-surface text-jester-ink'
                      : 'border-edge bg-canvas text-stone hover:text-bone'
                  }`}
                >
                  {config.jesterEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-center justify-between py-3">
                <div className="min-w-0">
                  <span className="flex items-center gap-2.5 text-[15px] font-medium text-bone">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-stone" />
                    Villagers
                  </span>
                  {villagersState.hasTooManySpecialRoles && (
                    <p role="alert" className="mt-1 pl-[18px] text-[12px] font-medium text-danger-ink">
                      Too many special roles
                    </p>
                  )}
                  {villagersState.isPendingMinimumPlayers && (
                    <p className="mt-1 pl-[18px] text-[12px] font-medium text-dim">
                      Balances at 4 players
                    </p>
                  )}
                </div>
                <span
                  className={`font-mono tabular-nums pr-2 text-[15px] font-semibold ${
                    villagersState.hasTooManySpecialRoles
                      ? 'text-danger-ink'
                      : villagersState.isPendingMinimumPlayers
                        ? 'text-dim'
                        : 'text-bone'
                  }`}
                >
                  {villagersState.displayText}
                </span>
              </div>
            </div>
          </section>

          {/* Section 2: Rules */}
          <section className="space-y-4 border-t border-hairline pt-6">
            <h3 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
              Rules
            </h3>

            <div>
              <p className="mb-2 text-[15px] font-medium text-bone">Reveal on elimination</p>
              <div className="grid grid-cols-2 gap-1 rounded-panel border border-hairline bg-canvas p-1">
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
                    className={`tactile-press min-h-[44px] cursor-pointer rounded-[8px] px-2 text-[13px] whitespace-nowrap transition-colors ${
                      config.gameMode === id
                        ? 'bg-bone font-semibold text-canvas'
                        : 'font-medium text-stone hover:text-bone'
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
              <p className="mb-2 text-[15px] font-medium text-bone">Vote visibility</p>
              <div className="grid grid-cols-2 gap-1 rounded-panel border border-hairline bg-canvas p-1">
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
                    className={`tactile-press min-h-[44px] cursor-pointer rounded-[8px] px-2 text-[13px] whitespace-nowrap transition-colors ${
                      config.voteVisibility === id
                        ? 'bg-bone font-semibold text-canvas'
                        : 'font-medium text-stone hover:text-bone'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <p className="text-[15px] font-medium text-bone">On vote tie</p>
                <span className="text-[12px] text-dim">Skip stays enabled</span>
              </div>
              <div className="grid grid-cols-2 gap-1 rounded-panel border border-hairline bg-canvas p-1">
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
                    className={`tactile-press min-h-[44px] cursor-pointer rounded-[8px] px-2 text-[13px] whitespace-nowrap transition-colors ${
                      config.tieBreakRule === id
                        ? 'bg-bone font-semibold text-canvas'
                        : 'font-medium text-stone hover:text-bone'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[15px] font-medium text-bone">Sound mode</p>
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
                    className={`tactile-press min-h-[44px] cursor-pointer rounded-[8px] px-2 text-[13px] whitespace-nowrap transition-colors ${
                      audioPrefs.mode === id
                        ? 'bg-bone font-semibold text-canvas'
                        : 'font-medium text-stone hover:text-bone'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <p aria-live="polite" className="mt-1.5 text-[12px] text-dim">
                {audioPrefs.mode === 'FUNNY'
                  ? 'Funny speaker test and night-kill music.'
                  : 'Classic narrator and chime audio.'}
              </p>
            </div>
          </section>

          {/* Section 3: Timers */}
          <section className="border-t border-hairline pt-6">
            <h3 className="mb-2 text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
              Timers
            </h3>

            <div
              className="divide-y divide-hairline"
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
                    className={`flex items-center justify-between gap-3 py-3 ${
                      isInvalid ? 'animate-shake-x' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="block text-[15px] leading-snug font-medium text-bone">
                        {label}
                      </span>
                      <span
                        id={`timer-hint-${key}`}
                        role={isInvalid ? 'alert' : undefined}
                        className={`mt-0.5 block text-[12px] leading-snug ${
                          isInvalid ? 'text-danger-ink' : 'text-dim'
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
                        aria-describedby={isInvalid ? `timer-hint-${key}` : undefined}
                        disabled={starting}
                        value={timerDrafts[key] ?? String(config[key])}
                        onChange={(event) => {
                          const raw = event.target.value;
                          setTimerDrafts((prev) => ({ ...prev, [key]: raw }));
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') event.currentTarget.blur();
                        }}
                        className="font-mono tabular-nums min-h-[44px] w-[72px] rounded-[8px] border border-control bg-canvas text-center text-[16px] font-medium text-bone focus:border-ochre aria-invalid:border-danger-ink aria-invalid:text-danger-ink"
                      />
                      <span className="text-[12px] text-dim">s</span>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>
        </BottomSheet>
      )}
    </div>
  );
}
