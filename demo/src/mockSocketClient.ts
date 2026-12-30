import {
  CLIENT_EVENTS,
  DEFAULT_GAME_CONFIG,
  DOCTOR_POST_CONFIRM_MS,
  KILLER_POST_CONFIRM_MS,
  POLICE_POST_CONFIRM_MS,
  VOTE_RESOLUTION_MS,
  type AckResponse,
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
let eventLogger: ((entry: DemoEventEntry) => void) | null = null;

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
    config: { ...DEFAULT_GAME_CONFIG, killerCount: 2, doctorCount: 1, policeCount: 1 },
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
      if (patch.gameMode !== undefined) nextConfig.gameMode = patch.gameMode;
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
          fellowKillerIds: ['p2'],
          hasSubmittedCurrentAction: false,
        },
      });
    } else if (event === CLIENT_EVENTS.ROLE_ACK) {
      store.setSnapshot({
        ...snap,
        players: snap.players.map((p) => (p.id === snap.me.id ? { ...p, roleAcked: true } : p)),
        me: { ...snap.me, hasSubmittedCurrentAction: true },
      });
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
          signal: sel.signal ?? null,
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
      });
      if (everyoneLocked) {
        store.setSnapshot({
          ...snap,
          me: { ...snap.me, hasSubmittedCurrentAction: true },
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
