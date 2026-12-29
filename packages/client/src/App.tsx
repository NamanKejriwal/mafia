import { useEffect, useRef, useState } from 'react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { audioController } from './audio/audioController.js';
import { wakeLockManager } from './audio/wakeLock.js';
import { Button } from './components/Button.js';
import { ConnectionBadge } from './components/ConnectionBadge.js';
import { HostControlsDrawer } from './components/HostControlsDrawer.js';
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

function isNightPhase(phase: ClientGameSnapshot['phase']): boolean {
  return (
    phase === 'NIGHT_START' ||
    phase === 'NIGHT_SLEEP' ||
    phase === 'KILLER_PHASE' ||
    phase === 'DOCTOR_PHASE' ||
    phase === 'POLICE_PHASE' ||
    phase === 'NIGHT_RESOLUTION'
  );
}

function isActiveMatchPhase(phase: ClientGameSnapshot['phase']): boolean {
  return phase !== 'LOBBY' && phase !== 'GAME_OVER';
}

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

    if (isHost && phase !== null && isActiveMatchPhase(phase)) {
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

  const handleBackHome = ({ clearStoredSession }: { clearStoredSession: boolean }) => {
    if (clearStoredSession) {
      clearSession();
    }
    audioController.setNightAmbient(false);
    audioController.resetSeq();
    clockSync.reset();
    resetSession();
    setHostMenuOpen(false);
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
          />
        );
      case 'DISCUSSION':
        return (
          <DiscussionScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
          />
        );
      case 'VOTE_TIE_DEFENSE':
        return (
          <VoteTieDefenseScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
          />
        );
      case 'VOTING':
      case 'VOTE_TIE_ROUND':
        return (
          <VotingScreen snapshot={snapshot} onOpenHostMenu={() => setHostMenuOpen(true)} />
        );
      case 'VOTE_RESOLUTION':
        return (
          <VoteResultScreen
            snapshot={snapshot}
            onOpenHostMenu={() => setHostMenuOpen(true)}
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

  const elimination = snapshot && getElimination(snapshot);
  const isOnSleepingScreen =
    snapshot !== null && !elimination &&
    (snapshot.phase === 'NIGHT_START' ||
      snapshot.phase === 'NIGHT_SLEEP' ||
      snapshot.phase === 'NIGHT_RESOLUTION' ||
      (snapshot.phase === 'KILLER_PHASE' &&
        (!(snapshot.me.isAlive && snapshot.me.role === 'KILLER') ||
          killerGrid?.confirmedIds?.includes(snapshot.me.id) || killerGrid?.allConfirmed)) ||
      (snapshot.phase === 'DOCTOR_PHASE' &&
        (!(snapshot.me.isAlive && snapshot.me.role === 'DOCTOR') ||
          snapshot.me.hasSubmittedCurrentAction)) ||
      (snapshot.phase === 'POLICE_PHASE' &&
        !(snapshot.me.isAlive && snapshot.me.role === 'POLICE')));

  const hostName = snapshot?.players.find((p) => p.isHost)?.displayName ?? 'the host';
  const showPausedOverlay =
    snapshot !== null &&
    snapshot.isPaused &&
    isActiveMatchPhase(snapshot.phase) &&
    !superseded &&
    !sessionExpired;

  const privatePhase = snapshot !== null && (isNightPhase(snapshot.phase) || snapshot.phase === 'ROLE_REVEAL');
  const showRecovery = !showPausedOverlay && !privatePhase && !superseded && !sessionExpired && !hostMenuOpen;
  const hidePrivatePhase = showPausedOverlay && privatePhase;

  return (
    <div className="flex min-h-dvh w-full justify-center bg-[#0c0c0b]">
      <main
        ref={viewportRef}
        className={`relative flex h-[var(--visible-height,100dvh)] w-full max-w-[430px] flex-col overflow-hidden ${
          isOnSleepingScreen && !showPausedOverlay && !superseded && !sessionExpired
            ? 'bg-sleep'
            : 'bg-canvas'
        }`}
      >
        {/* Host audio-blocked recovery banner */}
        {isHost && audioBlocked && showRecovery && snapshot && isActiveMatchPhase(snapshot.phase) && (
          <div
            role="alert"
            className="mx-3 mb-1 mt-2 flex shrink-0 flex-wrap items-center justify-between gap-x-3 rounded-panel border border-ochre bg-surface px-3 py-1"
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
        {actionError !== null &&
          snapshot !== null &&
          snapshot.phase !== 'LOBBY' &&
          showRecovery && (
            <div
              role="alert"
              className="mx-3 my-1 flex shrink-0 items-center justify-between gap-3 rounded-panel border border-[#61241e] bg-surface px-3 py-1 text-[13px] text-[#ef8d82]"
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

        <div className="relative min-h-0 flex-1" inert={showPausedOverlay || superseded || sessionExpired || hostMenuOpen}>
          {!isOnSleepingScreen && !(snapshot && isNightPhase(snapshot.phase)) && !superseded && !sessionExpired && (
            <ConnectionBadge state={connectionState} />
          )}

          {!hidePrivatePhase && (snapshot && elimination ? (
            <SpectatorScreen
              key={snapshot.me.id}
              snapshot={snapshot}
              elimination={elimination}
              onOpenHostMenu={() => setHostMenuOpen(true)}
            >
              {renderPhase()}
            </SpectatorScreen>
          ) : renderPhase())}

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
            className={`safe-bottom absolute inset-0 z-40 flex flex-col justify-between gap-6 overflow-y-auto px-6 pt-12 ${privatePhase ? 'bg-sleep' : 'bg-canvas'}`}
          >
            <div>
              <div className="mb-6 h-[1px] w-12 bg-ochre" aria-hidden="true" />
              <h2 className="font-display text-[48px] leading-[0.98] tracking-[-0.02em] text-bone">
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
            {isHost && (
              <div className="space-y-2.5">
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
            className="safe-bottom absolute inset-0 z-50 flex flex-col justify-between bg-canvas px-6 pt-20"
          >
            <div>
              <div className="mb-6 h-[1px] w-12 bg-bone/40" aria-hidden="true" />
              <h2 className="font-display text-[44px] leading-[0.98] tracking-[-0.02em] text-bone">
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
            className="safe-bottom absolute inset-0 z-50 flex flex-col justify-between bg-canvas px-6 pt-20"
          >
            <div>
              <div className="mb-6 h-[1px] w-12 bg-vermilion" aria-hidden="true" />
              <h2 className="font-display text-[44px] leading-[0.98] tracking-[-0.02em] text-bone">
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
      </main>
    </div>
  );
}

export default App;
