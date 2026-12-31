import {
  CLIENT_EVENTS,
  DEFAULT_GAME_CONFIG,
  DOCTOR_POST_CONFIRM_MS,
  KILLER_POST_CONFIRM_MS,
  POLICE_POST_CONFIRM_MS,
  VOTE_RESOLUTION_MS,
  getSuggestedPreset,
  type AckResponse,
  type AudioCueId,
  type ClientGameSnapshot,
  type ClientToServerEvents,
  type ErrorCode,
  type KillerSelectPayload,
  type RoomConfigUpdatePayload,
  type RoomCreateDemoPayload,
  type RoomCreatePayload,
  type RoomJoinPayload,
  type RoomKickPayload,
  type RoomReadyPayload,
  type TargetIdPayload,
  type VoteConfirmPayload,
} from '@mafia/shared';
import { audioController } from '../../packages/client/src/audio/audioController.js';
import {
  clearSession,
  loadSession,
  saveSession,
} from '../../packages/client/src/net/sessionStorage.js';
import { useGameStore } from '../../packages/client/src/store/useGameStore.js';
import { DEMO_ROOM_CODE } from './scenarios.js';

export { clearSession, loadSession, saveSession };

export interface DemoEventEntry {
  id: number;
  time: string;
  event: string;
  payload: unknown;
  ok: boolean;
}

type EventData<E extends keyof ClientToServerEvents> = Parameters<ClientToServerEvents[E]>[1] extends (
  response: AckResponse<infer T>,
) => void
  ? T
  : undefined;

type EventPayload<E extends keyof ClientToServerEvents> = Parameters<ClientToServerEvents[E]>[0];

let simulateNetworkError = false;
let eventSeq = 0;
let audioSeq = 0;
let nightTimers: number[] = [];
let eventLogger: ((entry: DemoEventEntry) => void) | null = null;

function clearNightTimers(): void {
  for (const id of nightTimers) {
    window.clearTimeout(id);
  }
  nightTimers = [];
}

function scheduleNight(ms: number, fn: () => void): void {
  const id = window.setTimeout(() => {
    nightTimers = nightTimers.filter((t) => t !== id);
    fn();
  }, ms);
  nightTimers.push(id);
}

function playDemoCue(cueId: AudioCueId, playerName?: string): void {
  const store = useGameStore.getState();
  if (store.snapshot?.me.isHost !== true) return;
  audioController.setHostMode(true);
  audioSeq += 1;
  audioController.enqueueCue({
    seq: audioSeq,
    cueId,
    fallbackText: playerName ? `Last night, ${playerName} was eliminated.` : cueId,
    ...(playerName !== undefined ? { playerName } : {}),
    phaseVersion: store.snapshot.phaseVersion,
    timestamp: Date.now(),
  });
}

function runMockNightSequenceAfterKill(victimId: string): void {
  clearNightTimers();
  const store = useGameStore.getState();
  const snap0 = store.snapshot;
  if (!snap0) return;
  const victim = snap0.players.find((p) => p.id === victimId);
  const now0 = Date.now();

  // Brief post-lock sleep beat -> KILLERS_SLEEP
  scheduleNight(1_200, () => {
    const s = useGameStore.getState().snapshot;
    if (!s) return;
    useGameStore.getState().setSnapshot({
      ...s,
      phase: 'NIGHT_SLEEP',
      phaseVersion: s.phaseVersion + 1,
      phaseEndsAt: Date.now() + 3_000,
    });
    playDemoCue('KILLERS_SLEEP');

    // -> DOCTOR_PHASE
    scheduleNight(3_000, () => {
      const s2 = useGameStore.getState().snapshot;
      if (!s2) return;
      useGameStore.getState().setSnapshot({
        ...s2,
        phase: 'DOCTOR_PHASE',
        phaseVersion: s2.phaseVersion + 1,
        wakeBufferEndsAt: null,
        phaseEndsAt: Date.now() + 3_500,
      });
      playDemoCue('DOCTOR_WAKE');

      // -> NIGHT_SLEEP (DOCTOR_SLEEP)
      scheduleNight(3_500, () => {
        const s3 = useGameStore.getState().snapshot;
        if (!s3) return;
        useGameStore.getState().setSnapshot({
          ...s3,
          phase: 'NIGHT_SLEEP',
          phaseVersion: s3.phaseVersion + 1,
          phaseEndsAt: Date.now() + 2_500,
        });
        playDemoCue('DOCTOR_SLEEP');

        // -> POLICE_PHASE
        scheduleNight(2_500, () => {
          const s4 = useGameStore.getState().snapshot;
          if (!s4) return;
          useGameStore.getState().setSnapshot({
            ...s4,
            phase: 'POLICE_PHASE',
            phaseVersion: s4.phaseVersion + 1,
            wakeBufferEndsAt: null,
            phaseEndsAt: Date.now() + 3_500,
          });
          playDemoCue('POLICE_WAKE');

          // -> NIGHT_SLEEP (POLICE_SLEEP)
          scheduleNight(3_500, () => {
            const s5 = useGameStore.getState().snapshot;
            if (!s5) return;
            useGameStore.getState().setSnapshot({
              ...s5,
              phase: 'NIGHT_SLEEP',
              phaseVersion: s5.phaseVersion + 1,
              phaseEndsAt: Date.now() + 2_500,
            });
            playDemoCue('POLICE_SLEEP');

            // -> DAY_ANNOUNCEMENT (DAWN_WAKE + victim cue)
            scheduleNight(2_500, () => {
              const s6 = useGameStore.getState().snapshot;
              if (!s6) return;
              const nextPlayers = s6.players.map((p) =>
                p.id === victimId ? { ...p, isAlive: false } : p,
              );
              const nextHistory = [
                ...s6.publicHistory,
                {
                  kind: 'NIGHT_OUTCOME' as const,
                  number: s6.roundNumber || 1,
                  eliminatedPlayerId: victim?.id ?? null,
                  eliminatedPlayerName: victim?.displayName ?? null,
                },
              ];
              useGameStore.getState().setSnapshot({
                ...s6,
                phase: 'DAY_ANNOUNCEMENT',
                phaseVersion: s6.phaseVersion + 1,
                phaseEndsAt: Date.now() + 8_000,
                players: nextPlayers,
                publicHistory: nextHistory,
                me: {
                  ...s6.me,
                  isAlive: s6.me.id === victimId ? false : s6.me.isAlive,
                  hasSubmittedCurrentAction: false,
                },
              });
              playDemoCue('DAWN_WAKE');
              if (victim) {
                playDemoCue('PLAYER_ELIMINATED_NIGHT', victim.displayName);
              } else {
                playDemoCue('NOBODY_DIED');
              }

              // -> DISCUSSION
              scheduleNight(8_000, () => {
                const s7 = useGameStore.getState().snapshot;
                if (!s7 || s7.phase !== 'DAY_ANNOUNCEMENT') return;
                useGameStore.getState().setSnapshot({
                  ...s7,
                  phase: 'DISCUSSION',
                  phaseVersion: s7.phaseVersion + 1,
                  phaseEndsAt: Date.now() + s7.config.discussionSec * 1000,
                });
              });
            });
          });
        });
      });
    });
  });
  void now0;
}

export function setSimulateNetworkError(enabled: boolean): void {
  simulateNetworkError = enabled;
}

export function setEventLogger(logger: ((entry: DemoEventEntry) => void) | null): void {
  eventLogger = logger;
}

function logEvent(event: string, payload: unknown, ok: boolean): void {
  eventSeq += 1;
  const time = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  eventLogger?.({ id: eventSeq, time, event, payload, ok });
}

export function formatErrorCode(code: ErrorCode, fallback?: string): string {
  switch (code) {
    case 'ROOM_NOT_FOUND':
      return 'Room code not found or expired.';
    case 'ROOM_FULL':
      return 'This room is full (20 players max).';
    case 'NAME_TAKEN':
      return 'That name is already taken in this room.';
    case 'GAME_ALREADY_STARTED':
      return 'This game has already started.';
    case 'PLAYERS_NOT_READY':
      return 'Everyone must be connected and all non-host players ready.';
    case 'INVALID_CONFIG':
      return fallback ?? 'Check the role counts and rules before starting.';
    case 'UNAUTHORIZED':
      return fallback ?? 'Your session could not be verified.';
    case 'PLAYER_DEAD':
      return 'You have been eliminated and cannot act.';
    case 'FORBIDDEN_ROLE':
      return 'You cannot use this action right now.';
    case 'FORBIDDEN_HOST_ONLY':
      return 'Only the host can do that.';
    case 'INVALID_TARGET':
      return 'That player is not a valid target.';
    case 'ALREADY_SUBMITTED':
      return 'Your choice is already locked for this turn.';
    case 'TIME_EXPIRED':
      return fallback ?? 'Time is up for this turn.';
    case 'WRONG_PHASE':
      return 'That action is not available right now.';
    case 'RATE_LIMITED':
      return 'Slow down a moment and try again.';
    case 'INVALID_PAYLOAD':
      return fallback ?? 'Please check what you entered and try again.';
  }
}

export const CLIENT_SOCKET_OPTIONS = {
  transports: ['websocket', 'polling'] as Array<'websocket' | 'polling'>,
  tryAllTransports: true,
  autoConnect: false,
  reconnection: true,
  reconnectionDelay: 500,
  reconnectionDelayMax: 5_000,
};

export function connectSocket(): unknown {
  return null;
}

export function disconnectSocket(): void {
  // No-op in demo testbench
}

export async function attemptAutoReconnect(): Promise<void> {
  // No-op in demo testbench
}

export function attachVisibilityReconnect(): () => void {
  return () => {};
}

function makeLobbySnapshot(displayName: string, roomCode: string, isHost: boolean): ClientGameSnapshot {
  const now = Date.now();
  return {
    roomCode,
    serverTimeMs: now,
    phase: 'LOBBY',
    phaseVersion: 1,
    roundNumber: 0,
    isPaused: false,
    pausedByHostDisconnect: false,
    phaseStartedAt: null,
    wakeBufferEndsAt: null,
    phaseEndsAt: null,
    config: { ...DEFAULT_GAME_CONFIG, ...getSuggestedPreset(6) },
    players: [
      { id: 'p1', displayName, isHost, isAlive: true, isConnected: true, lobbyReady: true },
      { id: 'p2', displayName: 'Rahul', isHost: !isHost, isAlive: true, isConnected: true, lobbyReady: true },
      { id: 'p3', displayName: 'Neha', isHost: false, isAlive: true, isConnected: true, lobbyReady: true },
      { id: 'p4', displayName: 'Kabir', isHost: false, isAlive: true, isConnected: true, lobbyReady: true },
      { id: 'p5', displayName: 'Ananya', isHost: false, isAlive: true, isConnected: true, lobbyReady: true },
      { id: 'p6', displayName: 'Sam', isHost: false, isAlive: true, isConnected: true, lobbyReady: true },
    ],
    me: {
      id: 'p1',
      displayName,
      isHost,
      isAlive: true,
      role: null,
      team: null,
      hasSubmittedCurrentAction: false,
    },
    voteContext: null,
    publicHistory: [],
    gameOver: null,
  };
}

export async function emitAck<E extends keyof ClientToServerEvents>(
  event: E,
  payload: EventPayload<E>,
): Promise<AckResponse<EventData<E>>> {
  const now = Date.now();
  if (simulateNetworkError) {
    logEvent(event, payload, false);
    return {
      ok: false,
      code: 'TIME_EXPIRED',
      message: 'Simulated network error — please retry.',
      serverTimeMs: now,
    };
  }

  const store = useGameStore.getState();
  const snap = store.snapshot;

  if (event === CLIENT_EVENTS.ROOM_CREATE) {
    const { displayName } = payload as RoomCreatePayload;
    store.setSnapshot(makeLobbySnapshot(displayName, DEMO_ROOM_CODE, true));
    logEvent(event, payload, true);
    return {
      ok: true,
      serverTimeMs: now,
      data: { roomCode: DEMO_ROOM_CODE, playerId: 'p1', sessionToken: 'demo-token' } as EventData<E>,
    };
  }

  if (event === CLIENT_EVENTS.ROOM_JOIN) {
    const { displayName, roomCode } = payload as RoomJoinPayload;
    store.setSnapshot(makeLobbySnapshot(displayName, roomCode, false));
    logEvent(event, payload, true);
    return {
      ok: true,
      serverTimeMs: now,
      data: { roomCode, playerId: 'p1', sessionToken: 'demo-token' } as EventData<E>,
    };
  }

  if (event === CLIENT_EVENTS.ROOM_CREATE_DEMO) {
    const { displayName } = payload as RoomCreateDemoPayload;
    store.setSnapshot(makeLobbySnapshot(displayName, DEMO_ROOM_CODE, true));
    logEvent(event, payload, true);
    return {
      ok: true,
      serverTimeMs: now,
      data: { roomCode: DEMO_ROOM_CODE, playerId: 'p1', sessionToken: 'demo-token' } as EventData<E>,
    };
  }

  if (event === CLIENT_EVENTS.ROOM_LEAVE) {
    store.resetSession();
    logEvent(event, payload, true);
    return { ok: true, serverTimeMs: now };
  }

  if (snap) {
    if (event === CLIENT_EVENTS.ROOM_READY) {
      const { ready } = payload as RoomReadyPayload;
      store.setSnapshot({
        ...snap,
        players: snap.players.map((p) => (p.id === snap.me.id ? { ...p, lobbyReady: ready } : p)),
      });
    } else if (event === CLIENT_EVENTS.ROOM_CONFIG_UPDATE) {
      const patch = payload as RoomConfigUpdatePayload;
      const nextConfig = { ...snap.config };
      if (patch.killerCount !== undefined) nextConfig.killerCount = patch.killerCount;
      if (patch.doctorCount !== undefined) nextConfig.doctorCount = patch.doctorCount;
      if (patch.policeCount !== undefined) nextConfig.policeCount = patch.policeCount;
      if (patch.jesterEnabled !== undefined) nextConfig.jesterEnabled = patch.jesterEnabled;
      if (patch.gameMode !== undefined) nextConfig.gameMode = patch.gameMode;
      if (patch.voteVisibility !== undefined) nextConfig.voteVisibility = patch.voteVisibility;
      if (patch.tieBreakRule !== undefined) nextConfig.tieBreakRule = patch.tieBreakRule;
      if (patch.wakeBufferSec !== undefined) nextConfig.wakeBufferSec = patch.wakeBufferSec;
      if (patch.nightActionSec !== undefined) nextConfig.nightActionSec = patch.nightActionSec;
      if (patch.discussionSec !== undefined) nextConfig.discussionSec = patch.discussionSec;
      if (patch.votingSec !== undefined) nextConfig.votingSec = patch.votingSec;
      store.setSnapshot({ ...snap, config: nextConfig });
    } else if (event === CLIENT_EVENTS.ROOM_KICK) {
      const { targetPlayerId } = payload as RoomKickPayload;
      store.setSnapshot({
        ...snap,
        players: snap.players.filter((p) => p.id !== targetPlayerId),
      });
    } else if (event === CLIENT_EVENTS.ROOM_START) {
      clearNightTimers();
      audioSeq = 0;
      audioController.resetSeq();
      const fellowIds = snap.config.killerCount > 1 ? ['p2'] : [];
      store.setSnapshot({
        ...snap,
        phase: 'ROLE_REVEAL',
        phaseVersion: snap.phaseVersion + 1,
        roundNumber: 1,
        players: snap.players.map((p) => ({ ...p, roleAcked: p.id !== snap.me.id })),
        me: {
          ...snap.me,
          role: 'KILLER',
          team: 'MAFIA',
          fellowKillerIds: fellowIds,
          hasSubmittedCurrentAction: false,
        },
      });
    } else if (event === CLIENT_EVENTS.ROLE_ACK) {
      const nextPlayers = snap.players.map((p) => (p.id === snap.me.id ? { ...p, roleAcked: true } : p));
      const updated = {
        ...snap,
        players: nextPlayers,
        me: { ...snap.me, hasSubmittedCurrentAction: true },
      };
      store.setSnapshot(updated);
      // Simulate real server auto-advance into Night 1 + Godfather audio cues
      if (nextPlayers.every((p) => !p.isAlive || p.roleAcked)) {
        clearNightTimers();
        scheduleNight(900, () => {
          const cur = useGameStore.getState().snapshot;
          if (!cur || cur.phase !== 'ROLE_REVEAL') return;
          const t = Date.now();
          useGameStore.getState().setSnapshot({
            ...cur,
            phase: 'NIGHT_START',
            phaseVersion: cur.phaseVersion + 1,
            phaseStartedAt: t,
            phaseEndsAt: t + 5_800,
          });
          playDemoCue('NIGHT_FALL');
          scheduleNight(5_800, () => {
            const cur2 = useGameStore.getState().snapshot;
            if (!cur2 || cur2.phase !== 'NIGHT_START') return;
            const t2 = Date.now();
            useGameStore.getState().setSnapshot({
              ...cur2,
              phase: cur2.me.role === 'KILLER' ? 'KILLER_PHASE' : 'NIGHT_SLEEP',
              phaseVersion: cur2.phaseVersion + 1,
              phaseStartedAt: t2,
              wakeBufferEndsAt: cur2.me.role === 'KILLER' ? t2 + 2_500 : null,
              phaseEndsAt: t2 + 23_000,
              me: { ...cur2.me, hasSubmittedCurrentAction: false },
            });
            playDemoCue('KILLERS_WAKE');
          });
        });
      }
    } else if (event === CLIENT_EVENTS.NIGHT_KILLER_SELECT) {
      const sel = payload as KillerSelectPayload;
      const existing = store.killerGrid ?? {
        nightNumber: snap.roundNumber,
        selections: {},
        isLocked: false,
        lockedTargetId: null,
        confirmedIds: [],
        allConfirmed: false,
      };
      const nextSelections = {
        ...existing.selections,
        [snap.me.id]: {
          targetId: sel.targetId,
          signal: null,
          submitted: sel.submit === true,
        },
      };
      const fellowIds = snap.me.fellowKillerIds ?? [];
      const everyoneLocked =
        sel.submit === true &&
        (fellowIds.length === 0 ||
          fellowIds.every((id) => existing.selections[id]?.targetId === sel.targetId && existing.selections[id]?.submitted));
      store.setKillerGrid({
        ...existing,
        selections: nextSelections,
        isLocked: everyoneLocked,
        lockedTargetId: everyoneLocked ? sel.targetId : null,
        confirmedIds: everyoneLocked ? [snap.me.id, ...fellowIds] : [],
        allConfirmed: everyoneLocked,
      });
      if (everyoneLocked) {
        store.setSnapshot({
          ...snap,
          me: { ...snap.me, hasSubmittedCurrentAction: true },
        });
        runMockNightSequenceAfterKill(sel.targetId);
      } else if (sel.submit === true && fellowIds.length > 0) {
        // Mock teammate agrees after 650ms so Killer voting never gets stuck in the testbench
        scheduleNight(650, () => {
          const curSnap = useGameStore.getState().snapshot;
          const curGrid = useGameStore.getState().killerGrid;
          if (!curSnap || !curGrid || curSnap.phase !== 'KILLER_PHASE' || curGrid.isLocked) return;
          const partnerSelections = { ...curGrid.selections };
          for (const fid of fellowIds) {
            partnerSelections[fid] = { targetId: sel.targetId, signal: null, submitted: true };
          }
          useGameStore.getState().setKillerGrid({
            ...curGrid,
            selections: partnerSelections,
            isLocked: true,
            lockedTargetId: sel.targetId,
            confirmedIds: [curSnap.me.id, ...fellowIds],
            allConfirmed: true,
          });
          useGameStore.getState().setSnapshot({
            ...curSnap,
            me: { ...curSnap.me, hasSubmittedCurrentAction: true },
          });
          runMockNightSequenceAfterKill(sel.targetId);
        });
      }
    } else if (event === CLIENT_EVENTS.NIGHT_KILLER_CONFIRM) {
      const existing = store.killerGrid;
      if (existing) {
        const confirmedIds = Array.from(new Set([...(existing.confirmedIds ?? []), snap.me.id]));
        const allIds = [snap.me.id, ...(snap.me.fellowKillerIds ?? [])];
        const allConfirmed = allIds.every((id) => confirmedIds.includes(id));
        store.setKillerGrid({ ...existing, confirmedIds, allConfirmed });
        if (allConfirmed) {
          store.setSnapshot({ ...snap, phaseEndsAt: now + KILLER_POST_CONFIRM_MS });
        }
      }
    } else if (event === CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM) {
      store.setSnapshot({
        ...snap,
        phaseEndsAt: now + DOCTOR_POST_CONFIRM_MS,
        me: { ...snap.me, hasSubmittedCurrentAction: true },
      });
    } else if (event === CLIENT_EVENTS.NIGHT_POLICE_CONFIRM) {
      const { targetId } = payload as TargetIdPayload;
      const target = snap.players.find((p) => p.id === targetId);
      store.setSnapshot({
        ...snap,
        phaseEndsAt: now + POLICE_POST_CONFIRM_MS,
        me: { ...snap.me, hasSubmittedCurrentAction: true },
      });
      store.setPoliceResult({
        nightNumber: snap.roundNumber,
        targetId,
        targetName: target?.displayName ?? 'Player',
        isKiller: targetId === 'p2',
      });
    } else if (event === CLIENT_EVENTS.DAY_VOTE_CONFIRM) {
      const _vote = payload as VoteConfirmPayload;
      void _vote;
      if (snap.voteContext) {
        store.setSnapshot({
          ...snap,
          me: { ...snap.me, hasSubmittedCurrentAction: true },
          voteContext: {
            ...snap.voteContext,
            submittedCount: Math.min(snap.voteContext.totalLivingCount, snap.voteContext.submittedCount + 1),
          },
        });
      }
    } else if (event === CLIENT_EVENTS.HOST_PAUSE) {
      store.setSnapshot({ ...snap, isPaused: true, pausedByHostDisconnect: false });
    } else if (event === CLIENT_EVENTS.HOST_RESUME) {
      store.setSnapshot({ ...snap, isPaused: false, pausedByHostDisconnect: false });
    } else if (event === CLIENT_EVENTS.HOST_END_DISCUSSION) {
      store.setSnapshot({
        ...snap,
        phase: 'VOTING',
        phaseVersion: snap.phaseVersion + 1,
        phaseEndsAt: now + snap.config.votingSec * 1000,
        voteContext: {
          round: 1,
          mode: 'INITIAL',
          eligibleCandidateIds: snap.players.filter((p) => p.isAlive).map((p) => p.id),
          allowSkip: true,
          submittedCount: 0,
          totalLivingCount: snap.players.filter((p) => p.isAlive).length,
          revealedTally: null,
        },
      });
    } else if (event === CLIENT_EVENTS.HOST_FORCE_ADVANCE) {
      store.setSnapshot({
        ...snap,
        phase: snap.phase === 'VOTE_TIE_DEFENSE' ? 'VOTE_TIE_ROUND' : 'DISCUSSION',
        phaseVersion: snap.phaseVersion + 1,
        phaseEndsAt: now + VOTE_RESOLUTION_MS,
      });
    } else if (event === CLIENT_EVENTS.HOST_RESTART_LOBBY || event === CLIENT_EVENTS.ROOM_PLAY_AGAIN) {
      store.setSnapshot(makeLobbySnapshot(snap.me.displayName, snap.roomCode, snap.me.isHost));
    } else if (event === CLIENT_EVENTS.HOST_END_GAME) {
      store.setSnapshot({
        ...snap,
        phase: 'GAME_OVER',
        isPaused: false,
        gameOver: {
          winner: 'HOST_ENDED',
          durationSec: 240,
          totalNights: snap.roundNumber,
          players: snap.players.map((p) => ({
            id: p.id,
            displayName: p.displayName,
            role: p.id === 'p1' || p.id === 'p2' ? 'KILLER' : p.id === 'p3' ? 'DOCTOR' : p.id === 'p5' ? 'POLICE' : 'VILLAGER',
            team: p.id === 'p1' || p.id === 'p2' ? 'MAFIA' : 'CITY',
            isAlive: p.isAlive,
            eliminatedAtNight: null,
            eliminatedAtPhase: null,
          })),
          nightRecords: [],
          voteHistory: snap.publicHistory,
        },
      });
    }
  }

  logEvent(event, payload, true);
  return { ok: true, serverTimeMs: now };
}
