import { useEffect, useRef, useState } from 'react';
import { CLIENT_EVENTS } from '@mafia/shared';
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
  }, [audioPrefs.volume, audioPrefs.chimeEnabled]);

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
      const res = await emitAck(CLIENT_EVENTS.HOST_RESUME, {});
      if (!res.ok) {
        setActionError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setResuming(false);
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
            className="mx-3 mb-1 mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-panel border border-ochre bg-surface px-3 py-1.5"
          >
            <p className="text-[14px] font-semibold text-bone">
              Speaker audio paused
            </p>
            <button
              type="button"
              onClick={() => {
                void handleResumeAudio();
              }}
              className="tactile-press min-h-[48px] cursor-pointer rounded-panel bg-ochre px-3 text-[13px] font-semibold text-canvas"
            >
              Resume audio
            </button>
          </div>
        )}

        {/* Dismissible in-game action error banner */}
        {showActionErrorBanner && (
          <div
            role="alert"
            className="mx-3 my-1 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-panel border border-[#61241e] bg-surface px-3 py-1.5 text-[13px] text-[#ef8d82]"
          >
            <span className="min-w-0 flex-1">{actionError}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setActionError(null)}
              className="tactile-press min-h-[48px] shrink-0 cursor-pointer rounded-[6px] border border-edge px-2.5 text-[12px] font-semibold text-bone"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="relative min-h-0 flex-1" inert={showPausedOverlay || superseded || sessionExpired || hostMenuOpen || rolePeekOpen}>
          {showConnectionBadge && (
            <ConnectionBadge state={connectionState} />
          )}

          <div className={hidePrivatePhase ? 'hidden' : 'h-full'}>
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
            className={`safe-top safe-bottom absolute inset-0 z-40 flex flex-col justify-between gap-6 overflow-y-auto px-5 pt-[clamp(2rem,7svh,3rem)] sm:px-6 ${privatePhase ? 'bg-sleep' : 'bg-canvas'}`}
          >
            <div>
              <div className="mb-6 h-[1px] w-12 bg-ochre" aria-hidden="true" />
              <h2 className="font-display break-words text-[clamp(32px,10vw,48px)] leading-[0.98] tracking-[-0.02em] text-bone">
                {snapshot.pausedByHostDisconnect ? 'Host disconnected' : 'Game paused'}
              </h2>
              <p className="mt-4 max-w-[270px] text-[15px] leading-relaxed text-stone">
                {snapshot.pausedByHostDisconnect ? (
                  <>
                    Waiting for{' '}
                    <span className="font-medium text-bone">{hostName}</span> to reconnect.
                    The clock is stopped so no cues are missed.
                  </>
                ) : isNightPhase(snapshot.phase) ? (
                  isHost ? 'Resume when everyone is ready.' : 'Keep your eyes closed and wait for the next cue.'
                ) : (
                  isHost ? 'The clock is stopped. Resume when everyone is ready.' :
                  'The clock is stopped. Waiting for the host to resume.'
                )}
              </p>
            </div>
            {(showPausedActionError || isHost) && (
              <div className="space-y-2.5">
                {showPausedActionError && (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-3 rounded-panel border border-[#61241e] bg-surface px-3 py-1 text-[13px] text-[#ef8d82]"
                  >
                    <span className="min-w-0 flex-1">{actionError}</span>
                    <button
                      type="button"
                      aria-label="Dismiss error"
                      onClick={() => setActionError(null)}
                      className="tactile-press min-h-[48px] shrink-0 cursor-pointer rounded-[6px] border border-edge px-2.5 text-[12px] font-semibold text-bone"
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
            className="safe-top safe-bottom absolute inset-0 z-50 flex flex-col justify-between gap-6 overflow-y-auto bg-canvas px-5 pt-[clamp(2.5rem,9svh,5rem)] sm:px-6"
          >
            <div>
              <div className="mb-6 h-[1px] w-12 bg-bone/40" aria-hidden="true" />
              <h2 className="font-display break-words text-[clamp(30px,9.5vw,44px)] leading-[0.98] tracking-[-0.02em] text-bone">
                Continue in your other tab
              </h2>
              <p className="mt-4 max-w-[270px] text-[15px] leading-relaxed text-stone">
                This tab stopped receiving updates when you opened the room in another tab.
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => handleBackHome({ clearStoredSession: false })}
            >
              Back to home
            </Button>
          </div>
        )}

        {/* Session Expired Overlay */}
        {sessionExpired && !superseded && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Session expired"
            className="safe-top safe-bottom absolute inset-0 z-50 flex flex-col justify-between gap-6 overflow-y-auto bg-canvas px-5 pt-[clamp(2.5rem,9svh,5rem)] sm:px-6"
          >
            <div>
              <div className="mb-6 h-[1px] w-12 bg-vermilion" aria-hidden="true" />
              <h2 className="font-display break-words text-[clamp(30px,9.5vw,44px)] leading-[0.98] tracking-[-0.02em] text-bone">
                This room has closed
              </h2>
              <p className="mt-4 max-w-[270px] text-[15px] leading-relaxed text-stone">
                Ask the host for a new room code, then join that room.
              </p>
            </div>
            <Button
              variant="bone"
              onClick={() => handleBackHome({ clearStoredSession: true })}
            >
              Back to home
            </Button>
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
