import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Copy, DoorClosed, Pause, VolumeX, WifiOff } from 'lucide-react';
import { CLIENT_EVENTS, HOST_CLAIM_UNLOCK_MS } from '@mafia/shared';
import {
  deriveAppShellState,
  isActiveMatchPhase,
  isNightPhase,
} from './appShellState.js';
import { audioController } from './audio/audioController.js';
import { wakeLockManager } from './audio/wakeLock.js';
import { Button } from './components/Button.js';
import { ConnectionBadge } from './components/ConnectionBadge.js';
import { HostControlsDrawer } from './components/HostControlsDrawer.js';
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
  const viewportRef = useVisibleViewport();
  const lastRoomCodeRef = useRef<string | null>(null);

  useEffect(() => {
    audioController.setOnAudioBlocked((blocked) => {
      useGameStore.getState().setAudioBlocked(blocked);
    });
    connectSocket();
    const detachVisibility = attachVisibilityReconnect();
    return () => {
      detachVisibility();
      audioController.setNightAmbient(false);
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
      audioController.resetSeq();
      lastRoomCodeRef.current = roomCode;
    }
    audioController.setHostMode(isHost);

    if (phase !== null && isActiveMatchPhase(phase)) {
      void wakeLockManager.enable();
    } else {
      void wakeLockManager.disable();
    }
  }, [isHost, roomCode, phase]);

  // Host-only subtle ambient audio during night phases (never on non-Host phones)
  const isPaused = snapshot?.isPaused === true;
  useEffect(() => {
    audioController.setNightAmbient(
      isHost && audioUnlocked && !isPaused && phase !== null && isNightPhase(phase),
    );
  }, [isHost, audioUnlocked, isPaused, phase]);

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

  const renderPhase = () => {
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

  return (
    <div className="flex min-h-dvh w-full justify-center bg-[#0c0c0b]">
      <main
        ref={viewportRef}
        className={`safe-top relative flex h-[var(--visible-height,100dvh)] w-full max-w-[430px] flex-col overflow-hidden ${
          (isOnSleepingScreen || (phase !== null && isNightPhase(phase))) &&
          !showPausedOverlay &&
          !superseded &&
          !sessionExpired
            ? 'bg-sleep'
            : 'bg-canvas'
        }`}
      >
        {/* Host audio-blocked recovery banner */}
        {showAudioRecoveryBanner && (
          <div
            role="alert"
            className="mx-3 mt-2 mb-1 flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-ochre/45 bg-[#1a1610] px-3.5 py-2.5 shadow-md"
          >
            <p className="flex min-w-0 items-center gap-2 text-[13.5px] font-semibold text-bone">
              <VolumeX className="h-4 w-4 shrink-0 text-ochre" strokeWidth={1.85} aria-hidden="true" />
              <span className="truncate">Speaker audio paused</span>
            </p>
            <button
              type="button"
              onClick={() => {
                void handleResumeAudio();
              }}
              className="tactile-press min-h-[40px] shrink-0 cursor-pointer rounded-full bg-ochre px-3.5 text-[12.5px] font-semibold text-[#12110f]"
            >
              Resume audio
            </button>
          </div>
        )}

        {/* Dismissible in-game action error banner */}
        {showActionErrorBanner && (
          <div
            role="alert"
            className="mx-3 my-1 flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#9e3f35]/55 bg-[#241210] px-3.5 py-2.5 text-[13px] font-medium text-[#ef8d82]"
          >
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <span className="min-w-0 flex-1">{actionError}</span>
            </span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setActionError(null)}
              className="tactile-press min-h-[38px] shrink-0 cursor-pointer rounded-full border border-[#9e3f35]/60 bg-black/35 px-3 text-[12px] font-semibold text-bone"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col" inert={showPausedOverlay || superseded || sessionExpired || hostMenuOpen || rolePeekOpen}>
          {showConnectionBadge && (
            <ConnectionBadge state={connectionState} />
          )}

          <div className={hidePrivatePhase ? 'hidden' : 'min-h-0 flex-1'}>
            {snapshot && elimination ? (
              <SpectatorScreen
                key={snapshot.me.id}
                snapshot={snapshot}
                elimination={elimination}
                onOpenHostMenu={() => setHostMenuOpen(true)}
              >
                {renderPhase()}
              </SpectatorScreen>
            ) : renderPhase()}
          </div>

          {/* Minimal low-glare emergency Host touch target on SleepingScreen */}
          {isHost && isOnSleepingScreen && !showPausedOverlay && !superseded && !sessionExpired && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={() => setHostMenuOpen(true)}
              className="absolute top-2 right-2 z-30 min-h-[48px] min-w-[48px] cursor-pointer px-3 text-[11px] font-medium text-[#93908a]"
            >
              Host
            </button>
          )}

        </div>

        {/* Paused Overlay (manual vs Host disconnect > 10s per U-03) */}
        {showPausedOverlay && snapshot && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Game paused"
            className={`safe-top safe-bottom absolute inset-0 z-40 flex flex-col justify-between gap-6 overflow-hidden px-5 pt-8 sm:px-6 ${privatePhase ? 'bg-sleep' : 'bg-[#0c0b0a]'}`}
          >
            {!privatePhase && (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[360px]"
                  style={{
                    background: snapshot.pausedByHostDisconnect
                      ? 'radial-gradient(ellipse 85% 60% at 50% 34%, rgba(212, 59, 44, 0.16) 0%, transparent 72%)'
                      : 'radial-gradient(ellipse 85% 60% at 50% 34%, rgba(234, 200, 138, 0.15) 0%, transparent 72%)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="mafia-grain pointer-events-none absolute inset-0 opacity-[0.04]"
                />
              </>
            )}

            <div className="relative z-10 flex flex-1 flex-col items-center justify-center overflow-y-auto py-4 text-center">
              <div className="relative flex items-center justify-center">
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute h-24 w-24 rounded-full border ${
                    privatePhase
                      ? 'border-[#2b2722]'
                      : snapshot.pausedByHostDisconnect
                        ? 'border-[#9e3f35]/40 shadow-[0_0_40px_-8px_rgba(212,59,44,0.4)]'
                        : 'border-ochre/30 shadow-[0_0_40px_-8px_rgba(234,200,138,0.3)]'
                  }`}
                />
                <div
                  className={`relative z-10 flex h-16 w-16 items-center justify-center rounded-2xl border ${
                    privatePhase
                      ? 'border-[#2b2722] bg-[#0b0a09] text-[#a39988]'
                      : snapshot.pausedByHostDisconnect
                        ? 'border-[#9e3f35]/55 bg-[#241210] text-[#ef8d82]'
                        : 'border-ochre/35 bg-[#1e1a12] text-ochre'
                  }`}
                >
                  {snapshot.pausedByHostDisconnect ? (
                    <WifiOff className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Pause className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
                  )}
                </div>
              </div>

              <h2
                className={`mt-6 font-cinzel break-words text-[clamp(28px,9vw,38px)] leading-[1.08] font-semibold tracking-[0.05em] ${
                  privatePhase ? 'text-[#a39988]' : 'text-bone'
                }`}
              >
                {snapshot.pausedByHostDisconnect ? 'Host disconnected' : 'Game paused'}
              </h2>
              <p
                className={`mt-3.5 max-w-[280px] text-[14.5px] leading-relaxed ${
                  privatePhase ? 'text-[#6b645a]' : 'text-stone'
                }`}
              >
                {snapshot.pausedByHostDisconnect ? (
                  <>
                    Waiting for{' '}
                    <span className={privatePhase ? 'font-medium text-[#a39988]' : 'font-medium text-bone'}>
                      {hostName}
                    </span>{' '}
                    to reconnect. The clock is stopped so no cues are missed.
                  </>
                ) : isNightPhase(snapshot.phase) ? (
                  isHost ? 'Resume when everyone is ready.' : 'Keep your eyes closed and wait for the next cue.'
                ) : (
                  isHost ? 'The clock is stopped. Resume when everyone is ready.' :
                  'The clock is stopped. Waiting for the host to resume.'
                )}
              </p>
            </div>

            {(showPausedActionError || isHost || (!isHost && snapshot.pausedByHostDisconnect && hostClaimUnlocked)) && (
              <div className="relative z-10 space-y-2.5 pb-1">
                {showPausedActionError && (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#9e3f35]/55 bg-[#241210] px-3.5 py-2.5 text-[13px] font-medium text-[#ef8d82]"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.85} aria-hidden="true" />
                      <span className="min-w-0 flex-1">{actionError}</span>
                    </span>
                    <button
                      type="button"
                      aria-label="Dismiss error"
                      onClick={() => setActionError(null)}
                      className="tactile-press min-h-[38px] shrink-0 cursor-pointer rounded-full border border-[#9e3f35]/60 bg-black/35 px-3 text-[12px] font-semibold text-bone"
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
            role="dialog"
            aria-modal="true"
            aria-label="Opened in another tab"
            className="safe-top safe-bottom absolute inset-0 z-50 flex flex-col justify-between gap-6 overflow-hidden bg-[#0c0b0a] px-5 pt-8 sm:px-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[360px]"
              style={{
                background:
                  'radial-gradient(ellipse 85% 60% at 50% 34%, rgba(234, 200, 138, 0.12) 0%, transparent 72%)',
              }}
            />
            <div
              aria-hidden="true"
              className="mafia-grain pointer-events-none absolute inset-0 opacity-[0.04]"
            />

            <div className="relative z-10 flex flex-1 flex-col items-center justify-center overflow-y-auto py-4 text-center">
              <div className="relative flex items-center justify-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute h-24 w-24 rounded-full border border-hairline/90 shadow-[0_0_40px_-8px_rgba(244,239,228,0.18)]"
                />
                <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-2xl border border-hairline bg-surface/70 text-bone">
                  <Copy className="h-7 w-7" strokeWidth={1.7} aria-hidden="true" />
                </div>
              </div>
              <h2 className="mt-6 max-w-[320px] font-cinzel break-words text-[clamp(26px,8.5vw,34px)] leading-[1.1] font-semibold tracking-[0.04em] text-bone">
                Continue in your other tab
              </h2>
              <p className="mt-3.5 max-w-[270px] text-[14.5px] leading-relaxed text-stone">
                This tab stopped receiving updates when you opened the room in another tab.
              </p>
            </div>

            <div className="relative z-10 pb-1">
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
            role="dialog"
            aria-modal="true"
            aria-label="Session expired"
            className="safe-top safe-bottom absolute inset-0 z-50 flex flex-col justify-between gap-6 overflow-hidden bg-[#0c0b0a] px-5 pt-8 sm:px-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[360px]"
              style={{
                background:
                  'radial-gradient(ellipse 85% 60% at 50% 34%, rgba(212, 59, 44, 0.16) 0%, transparent 72%)',
              }}
            />
            <div
              aria-hidden="true"
              className="mafia-grain pointer-events-none absolute inset-0 opacity-[0.04]"
            />

            <div className="relative z-10 flex flex-1 flex-col items-center justify-center overflow-y-auto py-4 text-center">
              <div className="relative flex items-center justify-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute h-24 w-24 rounded-full border border-[#9e3f35]/45 shadow-[0_0_40px_-8px_rgba(212,59,44,0.38)]"
                />
                <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#9e3f35]/55 bg-[#241210] text-[#ef8d82]">
                  <DoorClosed className="h-7 w-7" strokeWidth={1.7} aria-hidden="true" />
                </div>
              </div>
              <h2 className="mt-6 max-w-[320px] font-cinzel break-words text-[clamp(26px,8.5vw,34px)] leading-[1.1] font-semibold tracking-[0.04em] text-bone">
                This room has closed
              </h2>
              <p className="mt-3.5 max-w-[270px] text-[14.5px] leading-relaxed text-stone">
                Ask the host for a new room code, then join that room.
              </p>
            </div>

            <div className="relative z-10 pb-1">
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
      </main>
    </div>
  );
}

export default App;
