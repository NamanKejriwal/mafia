import { io, type Socket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type AckResponse,
  type ClientToServerEvents,
  type ErrorCode,
  type RoomReadyPayload,
  type ServerToClientEvents,
} from '@mafia/shared';
import { audioController } from '../audio/audioController.js';
import { useGameStore } from '../store/useGameStore.js';
import { clockSync } from './clockSync.js';
import {
  clearSession,
  loadSession,
  saveSession,
} from './sessionStorage.js';

export { clearSession, loadSession, saveSession };

const ACK_TIMEOUT_MS = 10_000;

const FAIL_FAST_OFFLINE_EVENTS = new Set<keyof ClientToServerEvents>([
  CLIENT_EVENTS.ROOM_READY,
  CLIENT_EVENTS.ROOM_CONFIG_UPDATE,
  CLIENT_EVENTS.ROOM_KICK,
  CLIENT_EVENTS.ROOM_START,
  CLIENT_EVENTS.ROOM_LEAVE,
  CLIENT_EVENTS.ROOM_PLAY_AGAIN,
  CLIENT_EVENTS.ROLE_ACK,
  CLIENT_EVENTS.NIGHT_KILLER_SELECT,
  CLIENT_EVENTS.NIGHT_KILLER_CONFIRM,
  CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM,
  CLIENT_EVENTS.NIGHT_POLICE_CONFIRM,
  CLIENT_EVENTS.DAY_VOTE_CONFIRM,
  CLIENT_EVENTS.HOST_PAUSE,
  CLIENT_EVENTS.HOST_RESUME,
  CLIENT_EVENTS.HOST_END_DISCUSSION,
  CLIENT_EVENTS.HOST_FORCE_ADVANCE,
  CLIENT_EVENTS.HOST_RESTART_LOBBY,
  CLIENT_EVENTS.HOST_END_GAME,
  CLIENT_EVENTS.HOST_CLAIM,
]);

export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

type EventData<E extends keyof ClientToServerEvents> = Parameters<ClientToServerEvents[E]>[1] extends (
  response: AckResponse<infer T>,
) => void
  ? T
  : undefined;

type EventPayload<E extends keyof ClientToServerEvents> = Parameters<ClientToServerEvents[E]>[0];

let socketInstance: TypedClientSocket | null = null;
let listenersBound = false;
let reconnectInFlight = false;
let visibilityCleanup: (() => void) | null = null;
let lastWakePingAt = 0;

function wakeServerIfBrowser(): void {
  if (
    typeof window === 'undefined' ||
    typeof window.location?.origin !== 'string' ||
    typeof globalThis.fetch !== 'function'
  ) {
    return;
  }
  const now = Date.now();
  if (now - lastWakePingAt < 5_000) {
    return;
  }
  lastWakePingAt = now;
  void globalThis.fetch('/health', { cache: 'no-store' }).catch(() => {});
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
      return 'Time is up for this turn.';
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

function getSocket(): TypedClientSocket {
  if (!socketInstance) {
    socketInstance = io(CLIENT_SOCKET_OPTIONS);
  }

  if (!listenersBound) {
    listenersBound = true;
    const sock = socketInstance;

    sock.on('connect', () => {
      const store = useGameStore.getState();
      if (store.superseded) {
        sock.disconnect();
        return;
      }
      store.setConnectionState('connected');
      void attemptAutoReconnect();
    });

    sock.on('disconnect', () => {
      const store = useGameStore.getState();
      if (store.superseded) {
        store.setConnectionState('offline');
        return;
      }
      store.setConnectionState(sock.active ? 'reconnecting' : 'offline');
    });

    sock.io.on('reconnect_attempt', () => {
      if (!useGameStore.getState().superseded) {
        useGameStore.getState().setConnectionState('reconnecting');
        wakeServerIfBrowser();
      }
    });

    sock.io.on('reconnect_failed', () => {
      useGameStore.getState().setConnectionState('offline');
    });

    sock.on(SERVER_EVENTS.STATE_SNAPSHOT, (snapshot) => {
      useGameStore.getState().setSnapshot(snapshot);
      const accepted = useGameStore.getState().snapshot;
      if (
        accepted &&
        accepted.roomCode === snapshot.roomCode &&
        accepted.phaseVersion === snapshot.phaseVersion
      ) {
        clockSync.recordSnapshotTime(snapshot.serverTimeMs);
        audioController.setHostMode(snapshot.me.isHost);
        audioController.syncPhase(
          snapshot.phase,
          snapshot.phaseVersion,
          snapshot.isPaused,
          snapshot.roomCode,
        );
      }
    });

    sock.on(SERVER_EVENTS.STATE_PROGRESS, (progress) => {
      const current = useGameStore.getState().snapshot;
      if (
        current &&
        current.roomCode === progress.roomCode &&
        current.phase === progress.phase &&
        progress.phaseVersion >= current.phaseVersion
      ) {
        clockSync.recordSnapshotTime(progress.serverTimeMs);
      }
      useGameStore.getState().applyProgress(progress);
    });

    sock.on(SERVER_EVENTS.KILLER_GRID_UPDATE, (grid) => {
      useGameStore.getState().setKillerGrid(grid);
    });

    sock.on(SERVER_EVENTS.POLICE_RESULT, (result) => {
      useGameStore.getState().setPoliceResult(result);
    });

    sock.on(SERVER_EVENTS.AUDIO_CUE, (cue) => {
      const snapshot = useGameStore.getState().snapshot;
      if (snapshot?.me.isHost !== true) {
        return;
      }
      audioController.enqueueCue(cue);
    });

    sock.on(SERVER_EVENTS.SESSION_SUPERSEDED, () => {
      // Do NOT clear localStorage here — the newer tab in this browser shares it.
      const store = useGameStore.getState();
      audioController.setHostMode(false);
      store.setSuperseded(true);
      store.setConnectionState('offline');
      sock.io.opts.reconnection = false;
      sock.disconnect();
    });

    sock.on(SERVER_EVENTS.ERROR_ACTION, (payload) => {
      const store = useGameStore.getState();
      if (payload.code === 'ROOM_NOT_FOUND') {
        clearSession();
        audioController.setHostMode(false);
        store.resetSession();
        store.setSessionExpired(true);
        return;
      }
      if (payload.code === 'UNAUTHORIZED') {
        clearSession();
        audioController.setHostMode(false);
        store.resetSession();
        store.setActionError(payload.message || formatErrorCode(payload.code));
        return;
      }
      store.setActionError(formatErrorCode(payload.code, payload.message));
    });
  }

  return socketInstance;
}

export function connectSocket(): TypedClientSocket {
  const sock = getSocket();
  const store = useGameStore.getState();
  if (store.superseded) {
    return sock;
  }
  sock.io.opts.reconnection = true;
  if (!sock.connected) {
    store.setConnectionState('connecting');
    wakeServerIfBrowser();
    sock.connect();
  }
  return sock;
}

export function disconnectSocket(): void {
  if (!socketInstance) return;
  socketInstance.io.opts.reconnection = false;
  socketInstance.disconnect();
  useGameStore.getState().setConnectionState('offline');
}

export function emitAck<E extends keyof ClientToServerEvents>(
  event: E,
  payload: EventPayload<E>,
): Promise<AckResponse<EventData<E>>> {
  const sock = connectSocket();
  const sentAtMs = Date.now();
  const initialSnapshot = useGameStore.getState().snapshot;
  const phaseVersionAtSend = initialSnapshot?.phaseVersion;
  const serverTimeAtSend = initialSnapshot?.serverTimeMs;

  if (!sock.connected && FAIL_FAST_OFFLINE_EVENTS.has(event)) {
    return Promise.resolve({
      ok: false,
      code: 'TIME_EXPIRED',
      message: 'You are offline — reconnecting. Tap again once connected.',
      serverTimeMs: clockSync.getServerNow(),
    } as AckResponse<EventData<E>>);
  }

  return new Promise<AckResponse<EventData<E>>>((resolve) => {
    let settled = false;
    const timeoutId = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        code: 'TIME_EXPIRED',
        message: 'Server did not respond in time. Please try again.',
        serverTimeMs: clockSync.getServerNow(),
      });
    }, ACK_TIMEOUT_MS);

    const handleAck = (response: AckResponse<EventData<E>>) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeoutId);
      const receivedAtMs = Date.now();
      if (typeof response?.serverTimeMs === 'number') {
        clockSync.recordRttSample(sentAtMs, receivedAtMs, response.serverTimeMs);
      }
      if (response?.ok && phaseVersionAtSend !== undefined) {
        if (event === CLIENT_EVENTS.ROOM_READY) {
          useGameStore.getState().applyOwnProgressAck({
            kind: 'ROOM_READY',
            ready: (payload as RoomReadyPayload).ready,
            phaseVersion: phaseVersionAtSend,
          });
        } else if (event === CLIENT_EVENTS.ROLE_ACK) {
          useGameStore.getState().applyOwnProgressAck({
            kind: 'ROLE_ACK',
            phaseVersion: phaseVersionAtSend,
          });
        } else if (event === CLIENT_EVENTS.DAY_VOTE_CONFIRM) {
          useGameStore.getState().applyOwnProgressAck({
            kind: 'DAY_VOTE_CONFIRM',
            phaseVersion: phaseVersionAtSend,
            ...(serverTimeAtSend !== undefined ? { serverTimeAtSend } : {}),
          });
        }
      }
      resolve(response);
    };

    const rawEmit = sock.emit.bind(sock) as (
      ev: string,
      data: unknown,
      ack: (res: AckResponse<EventData<E>>) => void,
    ) => void;
    rawEmit(event, payload, handleAck);
  });
}

export async function attemptAutoReconnect(): Promise<void> {
  if (reconnectInFlight) return;
  const store = useGameStore.getState();
  if (store.superseded) return;

  const session = loadSession();
  if (!session) return;

  reconnectInFlight = true;
  try {
    const res = await emitAck(CLIENT_EVENTS.ROOM_RECONNECT, session);
    if (!res.ok) {
      if (res.code === 'ROOM_NOT_FOUND') {
        clearSession();
        audioController.setHostMode(false);
        useGameStore.getState().resetSession();
        useGameStore.getState().setSessionExpired(true);
      } else if (res.code === 'UNAUTHORIZED') {
        clearSession();
        audioController.setHostMode(false);
        useGameStore.getState().resetSession();
        useGameStore.getState().setActionError(formatErrorCode(res.code, res.message));
      }
    }
  } finally {
    reconnectInFlight = false;
  }
}

export function attachVisibilityReconnect(): () => void {
  if (visibilityCleanup) {
    return visibilityCleanup;
  }
  const onVisibilityChange = () => {
    if (useGameStore.getState().superseded) return;
    const session = loadSession();
    if (document.hidden || document.visibilityState === 'hidden') {
      if (session && socketInstance?.connected) {
        void emitAck(CLIENT_EVENTS.CLIENT_PRESENCE, { away: true });
      }
      return;
    }
    const sock = connectSocket();
    if (sock.connected) {
      if (session) {
        void emitAck(CLIENT_EVENTS.CLIENT_PRESENCE, { away: false });
      }
      void attemptAutoReconnect();
    }
    if (useGameStore.getState().snapshot?.me.isHost === true) {
      void audioController.checkAudioHealth();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  visibilityCleanup = () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    visibilityCleanup = null;
  };
  return visibilityCleanup;
}
