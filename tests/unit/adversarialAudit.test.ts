import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_EVENTS,
  DEFAULT_GAME_CONFIG,
  SERVER_EVENTS,
  type ClientGameSnapshot,
} from '@mafia/shared';
import {
  ackRole,
  advancePhaseOnTimeout,
  claimHost,
  kickPlayer,
  pauseGame,
  resumeGame,
  setLobbyReady,
  setNightPhaseOrderOverrideForTesting,
  startGame,
  voteConfirm,
} from '../../packages/server/src/engine/gameEngine.js';
import { projectRoomForPlayer } from '../../packages/server/src/projection/stateProjector.js';
import { SessionManager } from '../../packages/server/src/services/sessionManager.js';
import { InMemoryRoomStore } from '../../packages/server/src/store/inMemoryRoomStore.js';
import { RateLimiter } from '../../packages/server/src/socket/rateLimiter.js';
import { AudioController } from '../../packages/client/src/audio/audioController.js';
import { DEFAULT_FIXTURE_NOW, makeLobbyRoom, makeVotingRoom } from '../fixtures/roomFixtures.js';

const fakeSocketState = vi.hoisted(() => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const mockSocket = {
    connected: false,
    active: true,
    io: {
      opts: { reconnection: true },
      on: vi.fn(),
    },
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
    }),
    connect: vi.fn(),
    disconnect: vi.fn(() => {
      mockSocket.connected = false;
      mockSocket.active = false;
    }),
    emit: vi.fn(),
  };
  return {
    listeners,
    mockSocket,
    fire(event: string, ...args: unknown[]) {
      for (const fn of listeners.get(event) ?? []) {
        fn(...args);
      }
    },
  };
});

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => fakeSocketState.mockSocket),
}));

import {
  connectSocket,
  emitAck,
  saveSession,
  clearSession,
} from '../../packages/client/src/net/socketClient.js';
import { useGameStore } from '../../packages/client/src/store/useGameStore.js';

function makeSnapshot(
  overrides: Omit<Partial<ClientGameSnapshot>, 'me'> & {
    me?: Partial<ClientGameSnapshot['me']>;
  } = {},
): ClientGameSnapshot {
  const { me, ...rest } = overrides;
  return {
    roomCode: 'MK7PZ',
    serverTimeMs: 10_000,
    phase: 'VOTING',
    phaseVersion: 5,
    roundNumber: 1,
    isPaused: false,
    pausedByHostDisconnect: false,
    phaseStartedAt: null,
    wakeBufferEndsAt: null,
    phaseEndsAt: null,
    config: { ...DEFAULT_GAME_CONFIG },
    players: [],
    me: {
      id: 'p2',
      displayName: 'Guest',
      isHost: false,
      isAlive: true,
      role: 'VILLAGER',
      team: 'CITY',
      hasSubmittedCurrentAction: false,
      ...me,
    },
    voteContext: null,
    publicHistory: [],
    gameOver: null,
    ...rest,
  };
}

function makeReadyLobby4(nowMs = DEFAULT_FIXTURE_NOW) {
  const room = makeLobbyRoom(4, undefined, nowMs);
  for (const id of room.playerOrder) {
    const p = room.players[id]!;
    if (!p.isHost) {
      const res = setLobbyReady(room, id, true, nowMs);
      expect(res.ok).toBe(true);
    }
  }
  return room;
}

describe('Adversarial Real-World Edge-Case Audit (Fixed Behaviors)', () => {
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
    fakeSocketState.mockSocket.connected = false;
    fakeSocketState.mockSocket.connect.mockReset();
    fakeSocketState.mockSocket.emit.mockReset();
    useGameStore.getState().resetSession();
  });

  afterEach(() => {
    setNightPhaseOrderOverrideForTesting(null);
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

  it('1a. Resuming after kicking the last un-acked player in ROLE_REVEAL auto-advances to NIGHT_START', () => {
    const now = DEFAULT_FIXTURE_NOW;
    const room = makeReadyLobby4(now);
    const [hostId, p2Id, p3Id, p4Id] = room.playerOrder as [string, string, string, string];

    expect(startGame(room, hostId, now + 100).ok).toBe(true);
    // Avoid kicking the sole Killer (which legitimately ends the game instead of resuming).
    const others = [p2Id, p3Id, p4Id];
    const victimId = others.find((id) => room.players[id]?.role !== 'KILLER')!;
    const ackedOthers = others.filter((id) => id !== victimId);

    expect(ackRole(room, hostId, now + 200).ok).toBe(true);
    expect(ackRole(room, ackedOthers[0]!, now + 300).ok).toBe(true);
    expect(ackRole(room, ackedOthers[1]!, now + 400).ok).toBe(true);
    expect(room.phase).toBe('ROLE_REVEAL');

    expect(pauseGame(room, hostId, now + 500).ok).toBe(true);
    expect(kickPlayer(room, hostId, victimId, now + 600).ok).toBe(true);

    const resumeRes = resumeGame(room, hostId, now + 700);
    expect(resumeRes.ok).toBe(true);
    if (resumeRes.ok) {
      expect(room.phase).toBe('NIGHT_START');
      expect(resumeRes.effects.timerSpec?.action).toBe('SCHEDULE');
    }
  });

  it('1b. Resuming after kicking the last non-voting player in VOTING auto-resolves votes', () => {
    const now = DEFAULT_FIXTURE_NOW;
    const room = makeVotingRoom(1, 'INITIAL', { playerCount: 4, nowMs: now });
    const [hostId, p2Id, p3Id, p4Id] = room.playerOrder as [string, string, string, string];

    expect(voteConfirm(room, hostId, p2Id, now + 100).ok).toBe(true);
    expect(voteConfirm(room, p2Id, 'SKIP', now + 110).ok).toBe(true);
    expect(voteConfirm(room, p3Id, 'SKIP', now + 120).ok).toBe(true);
    expect(room.phase).toBe('VOTING');

    expect(pauseGame(room, hostId, now + 200).ok).toBe(true);
    expect(kickPlayer(room, hostId, p4Id, now + 300).ok).toBe(true);

    const resumeRes = resumeGame(room, hostId, now + 400);
    expect(resumeRes.ok).toBe(true);
    expect(room.phase).toBe('VOTE_RESOLUTION');
  });

  it('2. Kicking a voted-for player clears vote on server (UI derives lock from hasSubmittedCurrentAction)', () => {
    const now = DEFAULT_FIXTURE_NOW;
    const room = makeVotingRoom(1, 'INITIAL', { playerCount: 6, nowMs: now });
    const [hostId, voterId, targetId] = room.playerOrder as [string, string, string];

    expect(voteConfirm(room, voterId, targetId, now + 100).ok).toBe(true);
    expect(pauseGame(room, hostId, now + 200).ok).toBe(true);
    expect(kickPlayer(room, hostId, targetId, now + 300).ok).toBe(true);
    expect(resumeGame(room, hostId, now + 400).ok).toBe(true);

    expect(room.vote!.votes[voterId]).toBeUndefined();
    const projected = projectRoomForPlayer(room, voterId, now + 500);
    expect(projected.me.hasSubmittedCurrentAction).toBe(false);
  });

  it('3. Offline emitAck returns honest ok:false error instead of faking ok:true', async () => {
    connectSocket();
    saveSession({ roomCode: 'MK7PZ', playerId: 'p2', sessionToken: 'tok-offline' });
    fakeSocketState.fire(
      SERVER_EVENTS.STATE_SNAPSHOT,
      makeSnapshot({ phase: 'VOTING', phaseVersion: 5, roundNumber: 1 }),
    );

    fakeSocketState.mockSocket.connected = false;
    fakeSocketState.mockSocket.emit.mockClear();

    const offlineVote = await emitAck(CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'p3' });
    expect(offlineVote.ok).toBe(false);
    if (!offlineVote.ok) {
      expect(offlineVote.code).toBe('TIME_EXPIRED');
      expect(offlineVote.message.toLowerCase()).toContain('offline');
    }
    expect(fakeSocketState.mockSocket.emit).not.toHaveBeenCalled();
  });

  it('4. Host disconnecting in LOBBY or GAME_OVER sets hostDisconnectedAt and allows claimHost after grace period', () => {
    let now = DEFAULT_FIXTURE_NOW;
    const store = new InMemoryRoomStore(() => now);
    const sessions = new SessionManager(store, () => now);

    const created = sessions.createRoom('HostPlayer', 'sock-host');
    const roomCode = created.room.roomCode;
    const g1 = sessions.joinRoom(roomCode, 'Guest1', 'sock-g1');
    expect(g1.ok).toBe(true);
    const guestId = g1.ok ? g1.player.id : '';

    // LOBBY disconnect records hostDisconnectedAt and allows claimHost after 60s
    const discLobby = sessions.handleDisconnect('sock-host');
    expect(discLobby?.wasHost).toBe(true);
    expect(created.room.hostDisconnectedAt).toBe(now);
    const projectedBefore = projectRoomForPlayer(created.room, guestId, now);
    expect(projectedBefore.hostDisconnectedAt).toBe(now);

    const tooEarly = claimHost(created.room, guestId, now + 5_000);
    expect(tooEarly.ok).toBe(false);

    now += 65_000;
    const lobbyClaim = claimHost(created.room, guestId, now);
    expect(lobbyClaim.ok).toBe(true);
    expect(created.room.players[guestId]?.isHost).toBe(true);
    expect(created.room.players[created.player.id]?.isHost).toBe(false);
    expect(created.room.hostDisconnectedAt).toBeNull();

    // Re-test in GAME_OVER phase
    created.room.phase = 'GAME_OVER';
    const g2 = sessions.joinRoom(roomCode, 'Guest2', 'sock-g2'); // cannot join in GAME_OVER, disconnect new host instead
    expect(g2.ok).toBe(false);
    created.room.players[created.player.id]!.isConnected = true;
    created.room.players[created.player.id]!.activeSocketId = 'sock-host-2';
    const discGameOver = sessions.handleDisconnect('sock-g1');
    expect(discGameOver?.wasHost).toBe(true);
    expect(created.room.hostDisconnectedAt).toBe(now);

    now += 65_000;
    const gameOverClaim = claimHost(created.room, created.player.id, now);
    expect(gameOverClaim.ok).toBe(true);
    expect(created.room.players[created.player.id]?.isHost).toBe(true);
    expect(created.room.hostDisconnectedAt).toBeNull();
  });

  it('5. AudioController announces eliminated player name via TTS after static sting', async () => {
    const playClip = vi.fn(async () => {});
    const speak = vi.fn((_text: string, _vol: number, onEnd: () => void) => onEnd());
    const controller = new AudioController({
      playClip,
      preloadUrl: vi.fn(),
      speak,
      cancelSpeech: vi.fn(),
    });
    controller.setHostMode(true);
    controller.setChimeEnabled(false);

    controller.enqueueCue({
      seq: 1,
      cueId: 'PLAYER_ELIMINATED_NIGHT',
      playerName: 'Alice',
      fallbackText: 'Last night, Alice was eliminated.',
      phaseVersion: 4,
      timestamp: DEFAULT_FIXTURE_NOW,
    });

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(playClip).toHaveBeenCalledWith('/audio/player_eliminated.mp3', expect.any(Number));
    expect(speak).toHaveBeenCalledWith(
      'Last night, Alice was eliminated.',
      expect.any(Number),
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('7. config_update bucket allows 15 rapid taps (isolated from killer_select)', () => {
    const limiter = new RateLimiter(() => DEFAULT_FIXTURE_NOW);
    const results: boolean[] = [];
    for (let i = 0; i < 15; i += 1) {
      results.push(limiter.consume('host-sock', 'config_update'));
    }
    expect(results.every(Boolean)).toBe(true);
    expect(limiter.consume('host-sock', 'config_update')).toBe(false);
    // killer_select remains untouched
    expect(limiter.consume('host-sock', 'killer_select')).toBe(true);
  });

  it('8. Zero-count role (policeCount=0 in default 4-player preset) skips POLICE_PHASE completely', () => {
    const now = DEFAULT_FIXTURE_NOW;
    const room = makeReadyLobby4(now);
    const [hostId] = room.playerOrder as [string];
    expect(room.config.policeCount).toBe(0);

    expect(startGame(room, hostId, now).ok).toBe(true);
    for (const id of room.playerOrder) {
      ackRole(room, id, now + 50);
    }
    expect(room.phase).toBe('NIGHT_START');

    const cuesEmitted: string[] = [];
    let t = now + 100;
    for (let step = 0; step < 12 && room.phase !== 'DAY_ANNOUNCEMENT'; step += 1) {
      const res = advancePhaseOnTimeout(room, room.phaseVersion, t);
      expect(res.ok).toBe(true);
      if (res.ok) {
        for (const cue of res.effects.audioCues) {
          cuesEmitted.push(cue.cueId);
        }
      }
      expect(room.phase).not.toBe('POLICE_PHASE');
      t += 30_000;
    }

    expect(cuesEmitted).not.toContain('POLICE_WAKE');
    expect(cuesEmitted).not.toContain('POLICE_SLEEP');
  });
});
