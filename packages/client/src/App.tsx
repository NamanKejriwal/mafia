import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Copy, DoorClosed, Loader2, Pause, VolumeX, WifiOff } from 'lucide-react';
import { CLIENT_EVENTS, HOST_CLAIM_UNLOCK_MS } from '@mafia/shared';
import {
  deriveAppShellState,
  isActiveMatchPhase,
  isNightPhase,
  shouldMaskNightScreen,
} from './appShellState.js';
import { audioController } from './audio/audioController.js';
import { wakeLockManager } from './audio/wakeLock.js';
import {
  FOCUSABLE_SELECTOR,
  formatPhaseAnnouncement,
} from './components/a11y.js';
import { Button } from './components/Button.js';
import { ConnectionBadge } from './components/ConnectionBadge.js';
import { HostControlsDrawer } from './components/HostControlsDrawer.js';
import {
  prefersReducedMotion,
  resetMotionHistory,
  shouldPlayMotionOnce,
} from './components/motion.js';
import { RolePeekDrawer } from './components/RolePeekDrawer.js';
import { useVisibleViewport } from './components/useVisibleViewport.js';
import { clockSync } from './net/clockSync.js';
import {
  attachVisibilityReconnect,
  clearSession,
  connectSocket,
  disconnectSocket,
  emitAck,
  formatErrorCode,
  loadSession,
} from './net/socketClient.js';
import { DayAnnouncementScreen } from './screens/DayAnnouncementScreen.js';
import { DiscussionScreen } from './screens/DiscussionScreen.js';
import { DoctorNightScreen } from './screens/DoctorNightScreen.js';
import { GameOverScreen } from './screens/GameOverScreen.js';
import { KillerNightScreen } from './screens/KillerNightScreen.js';
import { LandingScreen } from './screens/LandingScreen.js';
import { LobbyScreen } from './screens/LobbyScreen.js';
import { PoliceNightScreen } from './screens/PoliceNightScreen.js';
import { RoleRevealScreen } from './screens/RoleRevealScreen.js';
import { SpectatorScreen } from './screens/SpectatorScreen.js';
import { getElimination } from './screens/spectator.js';
import { SleepingScreen } from './screens/SleepingScreen.js';
import { VoteResultScreen } from './screens/VoteResultScreen.js';
import { VoteTieDefenseScreen } from './screens/VoteTieDefenseScreen.js';
import { VotingScreen } from './screens/VotingScreen.js';
import { useGameStore } from './store/useGameStore.js';

export function App() {
  const snapshot = useGameStore((s) => s.snapshot);
  const killerGrid = useGameStore((s) => s.killerGrid);
  const connectionState = useGameStore((s) => s.connectionState);
  const superseded = useGameStore((s) => s.superseded);
  const sessionExpired = useGameStore((s) => s.sessionExpired);
  const audioUnlocked = useGameStore((s) => s.audioUnlocked);
  const audioBlocked = useGameStore((s) => s.audioBlocked);
  const audioPrefs = useGameStore((s) => s.audioPrefs);
  const actionError = useGameStore((s) => s.actionError);
  const setAudioUnlocked = useGameStore((s) => s.setAudioUnlocked);
  const setAudioBlocked = useGameStore((s) => s.setAudioBlocked);
  const setActionError = useGameStore((s) => s.setActionError);
  const resetSession = useGameStore((s) => s.resetSession);

  const [hostMenuOpen, setHostMenuOpen] = useState(false);
  const [rolePeekOpen, setRolePeekOpen] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [claimingHost, setClaimingHost] = useState(false);
  const [hostClaimUnlocked, setHostClaimUnlocked] = useState(false);
  const [dawnCurtainKey, setDawnCurtainKey] = useState<string | null>(null);
  const [nightDocumentHidden, setNightDocumentHidden] = useState(false);
  const [nightWindowBlurred, setNightWindowBlurred] = useState(false);
  const viewportRef = useVisibleViewport();
  const phaseContainerRef = useRef<HTMLDivElement>(null);
  const pausedOverlayRef = useRef<HTMLDivElement>(null);
  const supersededOverlayRef = useRef<HTMLDivElement>(null);
  const expiredOverlayRef = useRef<HTMLDivElement>(null);
  const lastRoomCodeRef = useRef<string | null>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const lastAnnouncedKeyRef = useRef<string>('');
  const [phaseAnnouncement, setPhaseAnnouncement] = useState<string>('');

  useEffect(() => {
    audioController.setOnAudioBlocked((blocked) => {
      useGameStore.getState().setAudioBlocked(blocked);
    });
    connectSocket();
    const detachVisibility = attachVisibilityReconnect();
    return () => {
      detachVisibility();
      audioController.setNightAmbient(false);
      audioController.syncPhase(null, 0, false);
      audioController.setOnAudioBlocked(null);
      void wakeLockManager.disable();
    };
  }, []);

  // Sync audio preferences cleanly
  useEffect(() => {
    audioController.setVolume(audioPrefs.volume);
    audioController.setChimeEnabled(audioPrefs.chimeEnabled);
    audioController.setAudioMode(audioPrefs.mode);
  }, [audioPrefs.volume, audioPrefs.chimeEnabled, audioPrefs.mode]);

  // Host-only audio sequence & Screen Wake Lock lifecycle
  const isHost = snapshot?.me.isHost === true;
  const roomCode = snapshot?.roomCode ?? null;
  const phase = snapshot?.phase ?? null;

  useEffect(() => {
    if (roomCode !== lastRoomCodeRef.current) {
      if (roomCode === null) {
        audioController.resetSeq();
      }
      resetMotionHistory();
      lastRoomCodeRef.current = roomCode;
      prevPhaseRef.current = null;
      setDawnCurtainKey(null);
    }
    audioController.setHostMode(isHost);

    if (phase !== null && isActiveMatchPhase(phase)) {
      void wakeLockManager.enable();
    } else {
      void wakeLockManager.disable();
    }
  }, [isHost, roomCode, phase]);

  // Night -> Day dawn horizon wipe (non-blocking, deduplicated, zero delay into night stealth)
  const roundNumber = snapshot?.roundNumber ?? 0;
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (
      prev !== null &&
      isNightPhase(prev as Parameters<typeof isNightPhase>[0]) &&
      phase === 'DAY_ANNOUNCEMENT' &&
      roomCode &&
      !prefersReducedMotion()
    ) {
      const key = `dawn-curtain:${roomCode}:${roundNumber}`;
      if (shouldPlayMotionOnce(key)) {
        setDawnCurtainKey(key);
        const timer = window.setTimeout(() => {
          setDawnCurtainKey((curr) => (curr === key ? null : curr));
        }, 480);
        return () => window.clearTimeout(timer);
      }
    }
    return undefined;
  }, [phase, roomCode, roundNumber]);

  // Host-only subtle ambient audio during night phases (never on non-Host phones)
  const isPaused = snapshot?.isPaused === true;
  useEffect(() => {
    audioController.setNightAmbient(
      isHost && audioUnlocked && !isPaused && phase !== null && isNightPhase(phase),
    );
  }, [isHost, audioUnlocked, isPaused, phase]);

  // Host-only public phase audio stingers (never on private/night phases, deduplicated per event)
  const phaseVersion = snapshot?.phaseVersion ?? 0;
  useEffect(() => {
    if (!isHost || !audioUnlocked || isPaused || !roomCode || !phase) return;
    const key = `${roomCode}:${phase}:${phaseVersion}`;
    if (phase === 'VOTING' || phase === 'VOTE_TIE_ROUND') {
      audioController.playStinger('VOTE_OPEN', key);
    } else if (phase === 'VOTE_TIE_DEFENSE') {
      audioController.playStinger('VOTE_TIE', key);
    } else if (phase === 'VOTE_RESOLUTION' && snapshot) {
      const outcome =
        [...snapshot.publicHistory]
          .reverse()
          .find((entry) => entry.kind === 'DAY_VOTE' && entry.number === roundNumber) ??
        [...snapshot.publicHistory].reverse().find((entry) => entry.kind === 'DAY_VOTE') ??
        null;
      if (outcome?.eliminatedPlayerId) {
        if (snapshot.config.gameMode === 'CLASSIC' && outcome.revealedRole === 'KILLER') {
          audioController.playStinger('KILLER_CAUGHT', key);
        } else {
          // Identical somber tone for Classic non-Killer & Masked mode (zero role leak)
          audioController.playStinger('VOTE_ELIMINATED', key, outcome.eliminatedPlayerName);
        }
      } else {
        audioController.playStinger('VOTE_NONE', key);
      }
    }
  }, [isHost, audioUnlocked, isPaused, roomCode, phase, phaseVersion, roundNumber, snapshot]);

  // Proactively prompt Host to unlock speaker audio on mid-game refresh (SRS-ERR-007)
  useEffect(() => {
    if (isHost && phase !== null && isActiveMatchPhase(phase) && !audioUnlocked) {
      setAudioBlocked(true);
    }
  }, [isHost, phase, audioUnlocked, setAudioBlocked]);

  // Close Host drawer if Host loses context
  useEffect(() => {
    if (!isHost && hostMenuOpen) {
      setHostMenuOpen(false);
    }
  }, [isHost, hostMenuOpen]);

  // Close Role Peek drawer outside active Day phases or if eliminated
  const isDayPhase =
    phase === 'DAY_ANNOUNCEMENT' ||
    phase === 'DISCUSSION' ||
    phase === 'VOTE_TIE_DEFENSE' ||
    phase === 'VOTING' ||
    phase === 'VOTE_TIE_ROUND' ||
    phase === 'VOTE_RESOLUTION';
  const isAlive = snapshot?.me.isAlive === true;
  useEffect(() => {
    if ((!isDayPhase || !isAlive) && rolePeekOpen) {
      setRolePeekOpen(false);
    }
  }, [isDayPhase, isAlive, rolePeekOpen]);

  const handleBackHome = ({ clearStoredSession }: { clearStoredSession: boolean }) => {
    if (clearStoredSession) {
      clearSession();
    }
    audioController.setNightAmbient(false);
    audioController.resetSeq();
    resetMotionHistory();
    clockSync.reset();
    resetSession();
    setHostMenuOpen(false);
    setRolePeekOpen(false);
    disconnectSocket();
    if (clearStoredSession) {
      connectSocket();
    }
  };

  const handleLeaveRoom = async () => {
    setActionError(null);
    const res = await emitAck(CLIENT_EVENTS.ROOM_LEAVE, {});
    if (
      res.ok ||
      res.code === 'ROOM_NOT_FOUND' ||
      res.code === 'UNAUTHORIZED' ||
      res.code === 'TIME_EXPIRED'
    ) {
      handleBackHome({ clearStoredSession: true });
      return;
    }
    setActionError(formatErrorCode(res.code, res.message));
  };

  const handleResumeFromPause = async () => {
    if (resuming) return;
    setActionError(null);
    setResuming(true);
    try {
      const audioOk = await audioController.unlockAudio();
      setAudioUnlocked(audioOk);
      setAudioBlocked(!audioOk);
      const res = await emitAck(CLIENT_EVENTS.HOST_RESUME, {});
      if (!res.ok) {
        setActionError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setResuming(false);
    }
  };

  // Track 60s unlock window for "Take over as Host" on Host disconnect overlay
  const pausedByHostDisconnect = snapshot?.pausedByHostDisconnect === true;
  const hostDisconnectedAt = snapshot?.hostDisconnectedAt ?? null;
  useEffect(() => {
    if (!pausedByHostDisconnect || hostDisconnectedAt === null || isHost) {
      setHostClaimUnlocked(false);
      return;
    }
    const update = () => {
      setHostClaimUnlocked(clockSync.getServerNow() - hostDisconnectedAt >= HOST_CLAIM_UNLOCK_MS);
    };
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, [pausedByHostDisconnect, hostDisconnectedAt, isHost]);

  const handleClaimHost = async () => {
    if (claimingHost) return;
    setActionError(null);
    setClaimingHost(true);
    try {
      const audioOk = await audioController.unlockAudio();
      setAudioUnlocked(audioOk);
      setAudioBlocked(!audioOk);
      const res = await emitAck(CLIENT_EVENTS.HOST_CLAIM, {});
      if (!res.ok) {
        setActionError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setClaimingHost(false);
    }
  };

  const handleResumeAudio = async () => {
    const ok = await audioController.unlockAudio();
    setAudioUnlocked(ok);
    setAudioBlocked(!ok);
  };

  const hasStoredSession = snapshot === null && loadSession() !== null;
  const showReconnectSkeleton =
    snapshot === null &&
    !superseded &&
    !sessionExpired &&
    hasStoredSession &&
    (connectionState === 'connecting' || connectionState === 'reconnecting');

  const elimination = snapshot ? getElimination(snapshot) : null;
  const hostName = snapshot?.players.find((p) => p.isHost)?.displayName ?? 'the host';
  const {
    isOnSleepingScreen,
    showPausedOverlay,
    privatePhase,
    hidePrivatePhase,
    showAudioRecoveryBanner,
    showActionErrorBanner,
    showPausedActionError,
    showConnectionBadge,
  } = deriveAppShellState({
    snapshot,
    killerGrid,
    elimination,
    superseded,
    sessionExpired,
    hostMenuOpen,
    audioBlocked,
    actionError,
  });

  // Match browser/PWA status bar color seamlessly to the active screen surface
  const isBlackSurface =
    !showPausedOverlay &&
    !superseded &&
    !sessionExpired &&
    (snapshot === null
      ? !showReconnectSkeleton
      : isOnSleepingScreen || (phase !== null && isNightPhase(phase)));

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isBlackSurface ? '#000000' : '#12110f');
    }
  }, [isBlackSurface]);

  const isPublicPhaseTransition =
    snapshot !== null &&
    phase !== null &&
    !isNightPhase(phase) &&
    !isOnSleepingScreen;
  const phaseTransitionKey = isPublicPhaseTransition
    ? `${roomCode ?? 'none'}:${phase}:${phaseVersion}`
    : 'stealth';

  const isActiveNightActor = Boolean(
    snapshot &&
      snapshot.me.isAlive &&
      ((phase === 'KILLER_PHASE' && snapshot.me.role === 'KILLER') ||
        (phase === 'DOCTOR_PHASE' && snapshot.me.role === 'DOCTOR') ||
        (phase === 'POLICE_PHASE' && snapshot.me.role === 'POLICE')),
  );

  // RC-4: Mask sensitive Killer, Doctor, and Police night screens when backgrounded or blurred
  useEffect(() => {
    if (!isActiveNightActor) {
      setNightDocumentHidden(false);
      setNightWindowBlurred(false);
      return undefined;
    }

    const syncVisibility = () => {
      setNightDocumentHidden(document.hidden);
    };
    const handleBlur = () => {
      setNightWindowBlurred(true);
    };
    const handleFocus = () => {
      setNightWindowBlurred(false);
      setNightDocumentHidden(document.hidden);
    };

    syncVisibility();
    setNightWindowBlurred(typeof document.hasFocus === 'function' ? !document.hasFocus() : false);

    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isActiveNightActor]);

  const nightPrivacyVeilActive = shouldMaskNightScreen({
    isActiveNightActor,
    documentHidden:
      nightDocumentHidden || (typeof document !== 'undefined' && document.hidden),
    windowBlurred: nightWindowBlurred,
  });

  // A11Y-01: Polite, spoiler-safe phase announcement + focus handoff on real phase changes
  useEffect(() => {
    const key = snapshot
      ? `${roomCode ?? 'none'}:${phase}:${roundNumber}:${isActiveNightActor ? 'act' : 'sleep'}`
      : 'landing';
    if (key === lastAnnouncedKeyRef.current) return;
    const isInitial = lastAnnouncedKeyRef.current === '';
    lastAnnouncedKeyRef.current = key;
    if (isInitial) return;

    const msg = formatPhaseAnnouncement(
      phase,
      roundNumber,
      Boolean(elimination),
      isActiveNightActor,
    );
    setPhaseAnnouncement(msg);
    if (!showPausedOverlay && !superseded && !sessionExpired && !hostMenuOpen && !rolePeekOpen) {
      phaseContainerRef.current?.focus({ preventScroll: true });
    }
  }, [
    snapshot,
    roomCode,
    phase,
    roundNumber,
    isActiveNightActor,
    elimination,
    showPausedOverlay,
    superseded,
    sessionExpired,
    hostMenuOpen,
    rolePeekOpen,
  ]);

  // A11Y-02: Focus move, Tab trap, and focus restore for full-screen overlays
  const activeOverlayRef = showPausedOverlay
    ? pausedOverlayRef
    : superseded
      ? supersededOverlayRef
      : sessionExpired
        ? expiredOverlayRef
        : null;
  const activeOverlayKey = showPausedOverlay
    ? 'paused'
    : superseded
      ? 'superseded'
      : sessionExpired
        ? 'expired'
        : null;

  useEffect(() => {
    const container = activeOverlayRef?.current;
    if (!activeOverlayKey || !container) return undefined;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const firstFocusable = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    (firstFocusable ?? container).focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const focusables = [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || !container.contains(active) || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || !container.contains(active) || active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (prev?.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [activeOverlayKey, activeOverlayRef]);

  const renderPhase = () => {
    if (showReconnectSkeleton) {
      return (
        <div
          role="status"
          aria-live="polite"
          className="flex h-full flex-col items-center justify-center bg-canvas px-6 text-center"
        >
          <Loader2
            className="h-6 w-6 animate-spin text-ochre"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <p className="mt-4 text-[15px] font-medium text-bone">Rejoining your room</p>
          <p className="mt-1 text-[12px] text-dim">Restoring your current game state…</p>
          <div aria-hidden="true" className="mt-8 w-full max-w-[260px] space-y-2">
            <div className="h-3 w-full rounded-full bg-surface" />
            <div className="mx-auto h-3 w-3/4 rounded-full bg-surface" />
          </div>
        </div>
      );
    }

    if (!snapshot) {
      return <LandingScreen />;
    }

    switch (snapshot.phase) {
      case 'LOBBY':
        return (
          <LobbyScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onLeaveRoom={handleLeaveRoom}
          />
        );
      case 'ROLE_REVEAL':
        return (
          <RoleRevealScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
          />
        );
      case 'NIGHT_START':
      case 'NIGHT_SLEEP':
      case 'NIGHT_RESOLUTION':
        return <SleepingScreen />;
      case 'KILLER_PHASE':
        return snapshot.me.isAlive && snapshot.me.role === 'KILLER' ? (
          <KillerNightScreen snapshot={snapshot} />
        ) : (
          <SleepingScreen />
        );
      case 'DOCTOR_PHASE':
        return snapshot.me.isAlive && snapshot.me.role === 'DOCTOR' ? (
          <DoctorNightScreen snapshot={snapshot} />
        ) : (
          <SleepingScreen />
        );
      case 'POLICE_PHASE':
        return snapshot.me.isAlive && snapshot.me.role === 'POLICE' ? (
          <PoliceNightScreen snapshot={snapshot} />
        ) : (
          <SleepingScreen />
        );
      case 'DAY_ANNOUNCEMENT':
        return (
          <DayAnnouncementScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onOpenRolePeek={snapshot.me.isAlive ? () => setRolePeekOpen(true) : undefined}
          />
        );
      case 'DISCUSSION':
        return (
          <DiscussionScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onOpenRolePeek={snapshot.me.isAlive ? () => setRolePeekOpen(true) : undefined}
          />
        );
      case 'VOTE_TIE_DEFENSE':
        return (
          <VoteTieDefenseScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onOpenRolePeek={snapshot.me.isAlive ? () => setRolePeekOpen(true) : undefined}
          />
        );
      case 'VOTING':
      case 'VOTE_TIE_ROUND':
        return (
          <VotingScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onOpenRolePeek={snapshot.me.isAlive ? () => setRolePeekOpen(true) : undefined}
          />
        );
      case 'VOTE_RESOLUTION':
        return (
          <VoteResultScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onOpenRolePeek={snapshot.me.isAlive ? () => setRolePeekOpen(true) : undefined}
          />
        );
      case 'GAME_OVER':
        return (
          <GameOverScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onLeaveRoom={handleLeaveRoom}
          />
        );
    }
  };

  return (
    <div
      className={`fixed inset-x-0 top-[var(--visible-offset-top,0px)] flex h-[var(--visible-height,100svh)] w-full justify-center overflow-hidden ${
        isBlackSurface ? 'bg-sleep' : 'bg-canvas'
      }`}
    >
      <main
        ref={viewportRef}
        className={`safe-top safe-x relative flex h-full w-full max-w-[430px] flex-col overflow-hidden ${
          isBlackSurface ? 'bg-sleep' : 'bg-canvas'
        }`}
      >
        {/* A11Y-01: Visually hidden polite phase-change announcer */}
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="sr-only"
        >
          {phaseAnnouncement}
        </div>

        {/* Host audio-blocked recovery banner */}
        {showAudioRecoveryBanner && (
          <div
            role="alert"
            className="mx-4 mt-2 mb-1 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-panel border border-ochre-border bg-ochre-surface px-4 py-2"
          >
            <p className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-bone">
              <VolumeX className="h-4 w-4 shrink-0 text-ochre" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">Speaker audio paused</span>
            </p>
            <button
              type="button"
              onClick={() => {
                void handleResumeAudio();
              }}
              className="tactile-press min-h-[44px] shrink-0 cursor-pointer rounded-[8px] bg-ochre px-4 text-[13px] font-semibold whitespace-nowrap text-canvas"
            >
              Resume audio
            </button>
          </div>
        )}

        {/* Dismissible in-game action error banner */}
        {showActionErrorBanner && (
          <div
            role="alert"
            className="animate-shake-x mx-4 my-1 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-panel border border-danger-border bg-danger-surface px-4 py-2 text-[13px] font-medium text-danger-ink"
          >
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words">{actionError}</span>
            </span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setActionError(null)}
              className="tactile-press min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border border-danger-border bg-sleep/40 px-3 text-[13px] font-semibold whitespace-nowrap text-bone"
            >
              Dismiss
            </button>
          </div>
        )}

        <div
          className="relative flex min-h-0 flex-1 flex-col"
          inert={showPausedOverlay || superseded || sessionExpired || hostMenuOpen || rolePeekOpen}
        >
          {showConnectionBadge && !showReconnectSkeleton && (
            <ConnectionBadge state={connectionState} />
          )}

          <div className={hidePrivatePhase ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
            <div
              ref={phaseContainerRef}
              tabIndex={-1}
              key={phaseTransitionKey}
              className={`flex min-h-0 flex-1 flex-col ${isPublicPhaseTransition ? 'phase-enter' : ''}`}
            >
              {snapshot && elimination ? (
                <SpectatorScreen
                  key={snapshot.me.id}
                  snapshot={snapshot}
                  elimination={elimination}
                  onOpenHostMenu={() => setHostMenuOpen(true)}
                >
                  {renderPhase()}
                </SpectatorScreen>
              ) : (
                renderPhase()
              )}
            </div>
          </div>

          {dawnCurtainKey && (
            <div
              key={dawnCurtainKey}
              aria-hidden="true"
              className="dawn-curtain pointer-events-none absolute inset-0 z-30"
            />
          )}

          {/* Minimal low-glare emergency Host touch target on SleepingScreen */}
          {isHost && isOnSleepingScreen && !showPausedOverlay && !superseded && !sessionExpired && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={() => setHostMenuOpen(true)}
              className="tactile-press absolute top-2 right-2 z-30 min-h-[44px] min-w-[48px] cursor-pointer rounded-panel px-3 text-[12px] font-medium text-night-muted hover:text-night-ink"
            >
              Host
            </button>
          )}
        </div>

        {/* Paused Overlay (manual vs Host disconnect > 10s per U-03) */}
        {showPausedOverlay && snapshot && (
          <div
            ref={pausedOverlayRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Game paused"
            className={`overlay-enter safe-top safe-bottom safe-x absolute inset-0 z-40 flex flex-col justify-between gap-6 overflow-hidden px-6 pt-8 ${
              privatePhase ? 'bg-sleep' : 'bg-canvas'
            }`}
          >
            <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto py-4 text-center">
              <div className="my-auto flex flex-col items-center">
              <div
                className={`flex h-16 w-16 items-center justify-center rounded-[16px] border ${
                  privatePhase
                    ? 'border-night-border bg-night-surface text-night-ink'
                    : snapshot.pausedByHostDisconnect
                      ? 'border-danger-border bg-danger-surface text-danger-ink'
                      : 'border-ochre-border bg-ochre-surface text-ochre'
                }`}
              >
                {snapshot.pausedByHostDisconnect ? (
                  <WifiOff className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Pause className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
                )}
              </div>

              <h2
                className={`mt-6 font-display text-balance text-[clamp(28px,8.5vw,36px)] leading-[1.1] font-semibold ${
                  privatePhase ? 'text-night-ink' : 'text-bone'
                }`}
              >
                {snapshot.pausedByHostDisconnect ? 'Host disconnected' : 'Game paused'}
              </h2>
              <p
                className={`mt-4 max-w-[280px] text-[15px] leading-relaxed ${
                  privatePhase ? 'text-night-muted' : 'text-stone'
                }`}
              >
                {snapshot.pausedByHostDisconnect ? (
                  <>
                    Waiting for{' '}
                    <span className={privatePhase ? 'font-medium text-night-ink' : 'font-medium text-bone'}>
                      {hostName}
                    </span>{' '}
                    to reconnect. The clock is stopped so no cues are missed.
                  </>
                ) : isNightPhase(snapshot.phase) ? (
                  isHost
                    ? 'Resume when everyone is ready.'
                    : 'Keep your eyes closed and wait for the next cue.'
                ) : isHost ? (
                  'The clock is stopped. Resume when everyone is ready.'
                ) : (
                  'The clock is stopped. Waiting for the host to resume.'
                )}
              </p>
              </div>
            </div>

            {(showPausedActionError || isHost || (!isHost && snapshot.pausedByHostDisconnect && hostClaimUnlocked)) && (
              <div className="space-y-2 pb-1">
                {showPausedActionError && (
                  <div
                    role="alert"
                    className="animate-shake-x flex items-center justify-between gap-2 rounded-panel border border-danger-border bg-danger-surface px-4 py-2 text-[13px] font-medium text-danger-ink"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span className="min-w-0 flex-1 break-words">{actionError}</span>
                    </span>
                    <button
                      type="button"
                      aria-label="Dismiss error"
                      onClick={() => setActionError(null)}
                      className="tactile-press min-h-[44px] shrink-0 cursor-pointer rounded-[8px] border border-danger-border bg-sleep/40 px-3 text-[13px] font-semibold whitespace-nowrap text-bone"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
                {isHost && (
                  <>
                    <Button
                      variant="sage"
                      loading={resuming}
                      onClick={() => {
                        void handleResumeFromPause();
                      }}
                    >
                      Resume game
                    </Button>
                    <Button variant="outline" onClick={() => setHostMenuOpen(true)}>
                      Host controls
                    </Button>
                  </>
                )}
                {!isHost && snapshot.pausedByHostDisconnect && hostClaimUnlocked && (
                  <Button
                    variant="bone"
                    loading={claimingHost}
                    onClick={() => {
                      void handleClaimHost();
                    }}
                  >
                    Take over as Host
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Duplicate Tab Superseded Overlay */}
        {superseded && (
          <div
            ref={supersededOverlayRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Opened in another tab"
            className="overlay-enter safe-top safe-bottom safe-x absolute inset-0 z-50 flex flex-col justify-between gap-6 overflow-hidden bg-canvas px-6 pt-8"
          >
            <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto py-4 text-center">
              <div className="my-auto flex flex-col items-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-[16px] border border-hairline bg-surface text-bone">
                <Copy className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h2 className="mt-6 max-w-[320px] font-display text-balance text-[clamp(26px,8vw,34px)] leading-[1.12] font-semibold text-bone">
                Continue in your other tab
              </h2>
              <p className="mt-4 max-w-[280px] text-[15px] leading-relaxed text-stone">
                This tab stopped receiving updates when you opened the room in another tab.
              </p>
              </div>
            </div>

            <div className="pb-1">
              <Button
                variant="outline"
                onClick={() => handleBackHome({ clearStoredSession: false })}
              >
                Back to home
              </Button>
            </div>
          </div>
        )}

        {/* Session Expired Overlay */}
        {sessionExpired && !superseded && (
          <div
            ref={expiredOverlayRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Session expired"
            className="overlay-enter safe-top safe-bottom safe-x absolute inset-0 z-50 flex flex-col justify-between gap-6 overflow-hidden bg-canvas px-6 pt-8"
          >
            <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto py-4 text-center">
              <div className="my-auto flex flex-col items-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-[16px] border border-danger-border bg-danger-surface text-danger-ink">
                <DoorClosed className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h2 className="mt-6 max-w-[320px] font-display text-balance text-[clamp(26px,8vw,34px)] leading-[1.12] font-semibold text-bone">
                This room has closed
              </h2>
              <p className="mt-4 max-w-[280px] text-[15px] leading-relaxed text-stone">
                Ask the host for a new room code, then join that room.
              </p>
              </div>
            </div>

            <div className="pb-1">
              <Button
                variant="bone"
                onClick={() => handleBackHome({ clearStoredSession: true })}
              >
                Back to home
              </Button>
            </div>
          </div>
        )}

        {/* Host-Only Drawer (zero secret props) */}
        {snapshot && isHost && !superseded && !sessionExpired && (
          <HostControlsDrawer
            open={hostMenuOpen}
            onClose={() => setHostMenuOpen(false)}
            phase={snapshot.phase}
            isPaused={snapshot.isPaused}
            players={snapshot.players}
            hostPlayerId={snapshot.me.id}
          />
        )}

        {/* Day Hold-to-Peek Private Role & Police Log Drawer */}
        {snapshot && isDayPhase && isAlive && !superseded && !sessionExpired && !showPausedOverlay && (
          <RolePeekDrawer
            open={rolePeekOpen}
            onClose={() => setRolePeekOpen(false)}
            snapshot={snapshot}
          />
        )}

        {/* RC-4: Opaque privacy veil for active night actors when hidden or unfocused */}
        {nightPrivacyVeilActive && (
          <div
            aria-hidden="true"
            data-testid="night-privacy-veil"
            onPointerDown={() => {
              if (!document.hidden) {
                setNightWindowBlurred(false);
              }
            }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-sleep"
          />
        )}
      </main>
    </div>
  );
}

export default App;
