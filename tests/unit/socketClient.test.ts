import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_EVENTS,
  DEFAULT_GAME_CONFIG,
  SERVER_EVENTS,
  type AudioCueDTO,
  type ClientGameSnapshot,
  type ErrorCode,
  type KillerGridDTO,
  type PoliceResultDTO,
} from '@mafia/shared';

type Listener = (...args: unknown[]) => void;

const fakeSocketState = vi.hoisted(() => {
  const listeners = new Map<string, Listener[]>();
  const ioListeners = new Map<string, Listener[]>();
  const mockSocket = {
    connected: false,
    active: true,
    io: {
      opts: { reconnection: true },
      on: vi.fn((event: string, fn: Listener) => {
        const list = ioListeners.get(event) ?? [];
        list.push(fn);
        ioListeners.set(event, list);
      }),
    },
    on: vi.fn((event: string, fn: Listener) => {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
    }),
    connect: vi.fn(() => {
      mockSocket.connected = true;
    }),
    disconnect: vi.fn(() => {
      mockSocket.connected = false;
      mockSocket.active = false;
    }),
    emit: vi.fn(),
  };

  return {
    listeners,
    ioListeners,
    mockSocket,
    fire(event: string, ...args: unknown[]) {
      for (const fn of listeners.get(event) ?? []) {
        fn(...args);
      }
    },
    reset() {
      listeners.clear();
      ioListeners.clear();
      mockSocket.connected = false;
      mockSocket.active = true;
      mockSocket.io.opts.reconnection = true;
      mockSocket.on.mockClear();
      mockSocket.io.on.mockClear();
      mockSocket.connect.mockClear();
      mockSocket.disconnect.mockClear();
      mockSocket.emit.mockClear();
    },
  };
});

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => fakeSocketState.mockSocket),
}));

const audioSpy = vi.hoisted(() => ({
  enqueueCue: vi.fn(),
  setHostMode: vi.fn(),
  syncPhase: vi.fn(),
}));

vi.mock('../../packages/client/src/audio/audioController.js', () => ({
  audioController: audioSpy,
}));

import {
  CLIENT_SOCKET_OPTIONS,
  attemptAutoReconnect,
  connectSocket,
  emitAck,
  formatErrorCode,
} from '../../packages/client/src/net/socketClient.js';
import { clockSync } from '../../packages/client/src/net/clockSync.js';
import {
  SESSION_STORAGE_KEY,
  clearSession,
  loadSession,
  saveSession,
} from '../../packages/client/src/net/sessionStorage.js';
import { useGameStore } from '../../packages/client/src/store/useGameStore.js';

function makeSnapshot(
  overrides: Omit<Partial<ClientGameSnapshot>, 'me'> & {
    me?: Partial<ClientGameSnapshot['me']>;
  } = {},
): ClientGameSnapshot {
  const { me, ...rest } = overrides;
  return {
    roomCode: 'MK7P4',
    serverTimeMs: 10_000,
    phase: 'LOBBY',
    phaseVersion: 1,
    roundNumber: 1,
    isPaused: false,
    pausedByHostDisconnect: false,
    phaseStartedAt: null,
    wakeBufferEndsAt: null,
    phaseEndsAt: null,
    config: { ...DEFAULT_GAME_CONFIG },
    players: [],
    me: {
      id: 'p1',
      displayName: 'Aarav',
      isHost: false,
      isAlive: true,
      role: null,
      team: null,
      hasSubmittedCurrentAction: false,
      ...me,
    },
    voteContext: null,
    publicHistory: [],
    gameOver: null,
    ...rest,
  };
}

describe('socketClient', () => {
  const storageMap = new Map<string, string>();
  const origWindow = globalThis.window;

  beforeEach(() => {
    storageMap.clear();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => storageMap.get(k) ?? null,
          setItem: (k: string, v: string) => storageMap.set(k, v),
          removeItem: (k: string) => storageMap.delete(k),
        },
      },
    });
    audioSpy.enqueueCue.mockClear();
    audioSpy.setHostMode.mockClear();
    audioSpy.syncPhase.mockClear();
    fakeSocketState.mockSocket.emit.mockReset();
    fakeSocketState.mockSocket.disconnect.mockClear();
    fakeSocketState.mockSocket.connect.mockClear();
    fakeSocketState.mockSocket.io.opts.reconnection = true;
    fakeSocketState.mockSocket.connected = false;
    clockSync.reset();
    useGameStore.getState().resetSession();
  });

  afterEach(() => {
    vi.useRealTimers();
    clearSession();
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: origWindow,
      });
    }
  });

  it('maps all 15 ErrorCode values to non-empty friendly messages', () => {
    const codes: ErrorCode[] = [
      'INVALID_PAYLOAD',
      'UNAUTHORIZED',
      'ROOM_NOT_FOUND',
      'ROOM_FULL',
      'NAME_TAKEN',
      'GAME_ALREADY_STARTED',
      'INVALID_CONFIG',
      'WRONG_PHASE',
      'PLAYER_DEAD',
      'FORBIDDEN_ROLE',
      'FORBIDDEN_HOST_ONLY',
      'INVALID_TARGET',
      'ALREADY_SUBMITTED',
      'TIME_EXPIRED',
      'RATE_LIMITED',
    ];
    for (const code of codes) {
      const msg = formatErrorCode(code);
      expect(typeof msg).toBe('string');
      expect(msg.length).toBeGreaterThan(0);
    }
    expect(formatErrorCode('INVALID_CONFIG', 'Need 4 players')).toBe('Need 4 players');
    expect(formatErrorCode('INVALID_PAYLOAD', 'Bad name')).toBe('Bad name');
  });

  it('emitAck updates clockSync using midpoint RTT on ack response', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    fakeSocketState.mockSocket.emit.mockImplementation(
      (_ev: string, _payload: unknown, ack: (res: unknown) => void) => {
        vi.setSystemTime(1_200);
        ack({ ok: true, serverTimeMs: 3_100 });
      },
    );

    const res = await emitAck(CLIENT_EVENTS.ROLE_ACK, {});
    expect(res.ok).toBe(true);
    // midpoint = 1100, serverTime = 3100 => offset = +2000
    expect(clockSync.getOffsetMs()).toBe(2_000);
  });

  it('emitAck resolves with TIME_EXPIRED after 10s timeout', async () => {
    vi.useFakeTimers();
    fakeSocketState.mockSocket.emit.mockImplementation(() => {
      // simulate dropped ack
    });

    const promise = emitAck(CLIENT_EVENTS.HOST_PAUSE, {});
    vi.advanceTimersByTime(10_000);
    const res = await promise;
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('TIME_EXPIRED');
    }
  });

  it('forwards STATE_SNAPSHOT, KILLER_GRID_UPDATE, POLICE_RESULT and enforces Host-only AUDIO_CUE', () => {
    connectSocket();

    // Non-host snapshot + audio cue must be ignored
    fakeSocketState.fire(SERVER_EVENTS.STATE_SNAPSHOT, makeSnapshot({ phaseVersion: 2, me: { isHost: false } }));
    expect(audioSpy.setHostMode).toHaveBeenLastCalledWith(false);
    expect(audioSpy.syncPhase).toHaveBeenLastCalledWith('LOBBY', 2, false, 'MK7P4');

    // Out-of-order stale snapshot is rejected before reaching audioController/clockSync
    audioSpy.syncPhase.mockClear();
    audioSpy.setHostMode.mockClear();
    fakeSocketState.fire(
      SERVER_EVENTS.STATE_SNAPSHOT,
      makeSnapshot({ phase: 'ROLE_REVEAL', phaseVersion: 1, me: { isHost: true } }),
    );
    expect(audioSpy.syncPhase).not.toHaveBeenCalled();
    expect(audioSpy.setHostMode).not.toHaveBeenCalled();

    const cue: AudioCueDTO = {
      seq: 1,
      cueId: 'NIGHT_FALL',
      fallbackText: 'Night falls.',
      phaseVersion: 2,
      timestamp: 10_000,
    };
    fakeSocketState.fire(SERVER_EVENTS.AUDIO_CUE, cue);
    expect(audioSpy.enqueueCue).not.toHaveBeenCalled();

    // Host receives audio cue
    fakeSocketState.fire(
      SERVER_EVENTS.STATE_SNAPSHOT,
      makeSnapshot({
        phase: 'KILLER_PHASE',
        phaseVersion: 3,
        roundNumber: 1,
        me: { isHost: true, isAlive: true, role: 'KILLER', team: 'MAFIA' },
      }),
    );
    expect(audioSpy.setHostMode).toHaveBeenLastCalledWith(true);
    fakeSocketState.fire(SERVER_EVENTS.AUDIO_CUE, cue);
    expect(audioSpy.enqueueCue).toHaveBeenCalledWith(cue);

    // Killer grid flows through
    const grid: KillerGridDTO = {
      nightNumber: 1,
      selections: { p1: { targetId: 'p2', signal: 'POLICE_Q' } },
      isLocked: false,
      lockedTargetId: null,
    };
    fakeSocketState.fire(SERVER_EVENTS.KILLER_GRID_UPDATE, grid);
    expect(useGameStore.getState().killerGrid).toEqual(grid);

    // Police result flows through when Police in POLICE_PHASE
    fakeSocketState.fire(
      SERVER_EVENTS.STATE_SNAPSHOT,
      makeSnapshot({
        phase: 'POLICE_PHASE',
        phaseVersion: 4,
        roundNumber: 1,
        me: { isHost: false, isAlive: true, role: 'POLICE', team: 'CITY' },
      }),
    );
    const result: PoliceResultDTO = {
      nightNumber: 1,
      targetId: 'p2',
      targetName: 'Priya',
      isKiller: false,
    };
    fakeSocketState.fire(SERVER_EVENTS.POLICE_RESULT, result);
    expect(useGameStore.getState().policeResult).toEqual(result);
  });

  it('SESSION_SUPERSEDED marks superseded, stops reconnect, disconnects, and preserves localStorage', () => {
    connectSocket();
    saveSession({
      roomCode: 'MK7P4',
      playerId: 'p1',
      sessionToken: 'tok-shared-with-new-tab',
    });

    fakeSocketState.fire(SERVER_EVENTS.SESSION_SUPERSEDED, { reason: 'NEW_TAB_CONNECTED' });

    expect(useGameStore.getState().superseded).toBe(true);
    expect(useGameStore.getState().connectionState).toBe('offline');
    expect(audioSpy.setHostMode).toHaveBeenCalledWith(false);
    expect(fakeSocketState.mockSocket.io.opts.reconnection).toBe(false);
    expect(fakeSocketState.mockSocket.disconnect).toHaveBeenCalled();
    expect(loadSession()).toEqual({
      roomCode: 'MK7P4',
      playerId: 'p1',
      sessionToken: 'tok-shared-with-new-tab',
    });
    expect(storageMap.has(SESSION_STORAGE_KEY)).toBe(true);
  });

  it('enables tryAllTransports with websocket+polling fallback (PERF-003)', () => {
    expect(CLIENT_SOCKET_OPTIONS.transports).toEqual(['websocket', 'polling']);
    expect(CLIENT_SOCKET_OPTIONS.tryAllTransports).toBe(true);
  });

  it('wires STATE_PROGRESS and immediate own post-ack updates (PERF-002)', async () => {
    connectSocket();
    fakeSocketState.fire(
      SERVER_EVENTS.STATE_SNAPSHOT,
      makeSnapshot({
        phase: 'LOBBY',
        phaseVersion: 4,
        me: { id: 'p2', isHost: false },
        players: [
          { id: 'p1', displayName: 'Host', isHost: true, isAlive: true, isConnected: true },
          { id: 'p2', displayName: 'Me', isHost: false, isAlive: true, isConnected: true, lobbyReady: false },
          { id: 'p3', displayName: 'Peer', isHost: false, isAlive: true, isConnected: true, lobbyReady: false },
        ],
      }),
    );

    fakeSocketState.mockSocket.emit.mockImplementation(
      (_ev: string, _payload: unknown, ack: (res: unknown) => void) => {
        ack({ ok: true, serverTimeMs: 11_000 });
      },
    );
    const res = await emitAck(CLIENT_EVENTS.ROOM_READY, { ready: true });
    expect(res.ok).toBe(true);
    // Updated locally right on ack before any STATE_PROGRESS packet arrives
    expect(useGameStore.getState().snapshot?.players[1]?.lobbyReady).toBe(true);

    fakeSocketState.fire(SERVER_EVENTS.STATE_PROGRESS, {
      roomCode: 'MK7P4',
      serverTimeMs: 11_150,
      phase: 'LOBBY',
      phaseVersion: 4,
      lobbyReadyById: { p2: true, p3: true },
    });
    expect(useGameStore.getState().snapshot?.players[2]?.lobbyReady).toBe(true);
  });

  it('ERROR_ACTION handles ROOM_NOT_FOUND, UNAUTHORIZED, and generic errors cleanly', () => {
    connectSocket();

    saveSession({ roomCode: 'MK7P4', playerId: 'p1', sessionToken: 'tok' });
    fakeSocketState.fire(SERVER_EVENTS.ERROR_ACTION, {
      code: 'ROOM_NOT_FOUND',
      message: 'Expired',
    });
    expect(loadSession()).toBeNull();
    expect(useGameStore.getState().sessionExpired).toBe(true);

    useGameStore.getState().resetSession();
    saveSession({ roomCode: 'MK7P4', playerId: 'p1', sessionToken: 'tok' });
    fakeSocketState.fire(SERVER_EVENTS.ERROR_ACTION, {
      code: 'UNAUTHORIZED',
      message: 'Removed by Host',
    });
    expect(loadSession()).toBeNull();
    expect(useGameStore.getState().actionError).toBe('Removed by Host');

    fakeSocketState.fire(SERVER_EVENTS.ERROR_ACTION, {
      code: 'RATE_LIMITED',
      message: 'Slow down',
    });
    expect(useGameStore.getState().actionError).toBe(formatErrorCode('RATE_LIMITED'));
  });

  it('returns honest ok:false offline error for retryable actions while disconnected without buffering emit', async () => {
    connectSocket();
    saveSession({ roomCode: 'MK7P4', playerId: 'p2', sessionToken: 'tok-retry' });
    fakeSocketState.fire(
      SERVER_EVENTS.STATE_SNAPSHOT,
      makeSnapshot({
        phase: 'DOCTOR_PHASE',
        phaseVersion: 7,
        me: { id: 'p2', isHost: false },
      }),
    );

    const origConnect = fakeSocketState.mockSocket.connect.getMockImplementation();
    fakeSocketState.mockSocket.connect.mockImplementation(() => {});
    fakeSocketState.mockSocket.connected = false;
    fakeSocketState.mockSocket.emit.mockClear();

    const offlineRes = await emitAck(CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, { targetId: 'p1' });
    expect(offlineRes.ok).toBe(false);
    if (!offlineRes.ok) {
      expect(offlineRes.code).toBe('TIME_EXPIRED');
      expect(offlineRes.message.toLowerCase()).toContain('offline');
    }
    // Must NOT emit while disconnected
    expect(fakeSocketState.mockSocket.emit).not.toHaveBeenCalled();

    if (origConnect) {
      fakeSocketState.mockSocket.connect.mockImplementation(origConnect);
    }
  });

  it('passes roomCode to syncPhase on immediate switch from Room A phaseVersion 10 to Room B phaseVersion 1', () => {
    connectSocket();

    fakeSocketState.fire(
      SERVER_EVENTS.STATE_SNAPSHOT,
      makeSnapshot({ roomCode: 'ROOMA', phase: 'VOTING', phaseVersion: 10, me: { isHost: true } }),
    );
    expect(audioSpy.syncPhase).toHaveBeenLastCalledWith('VOTING', 10, false, 'ROOMA');

    fakeSocketState.fire(
      SERVER_EVENTS.STATE_SNAPSHOT,
      makeSnapshot({ roomCode: 'ROOMB', phase: 'LOBBY', phaseVersion: 1, me: { isHost: true } }),
    );
    expect(audioSpy.syncPhase).toHaveBeenLastCalledWith('LOBBY', 1, false, 'ROOMB');
    expect(useGameStore.getState().snapshot?.roomCode).toBe('ROOMB');
    expect(useGameStore.getState().snapshot?.phaseVersion).toBe(1);
  });
});
