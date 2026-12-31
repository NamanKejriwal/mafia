import { afterEach, describe, expect, it, vi } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  DAY_ANNOUNCEMENT_MS,
  HOST_CLAIM_UNLOCK_MS,
  SERVER_EVENTS,
  type AckResponse,
  type ClientGameSnapshot,
  type RoomSessionData,
} from '@mafia/shared';
import { buildServer, type BuiltServer } from '../../packages/server/src/app.js';
import { loadConfig } from '../../packages/server/src/config.js';
import {
  claimHost,
  pauseGame,
  setPlayerPresence,
} from '../../packages/server/src/engine/gameEngine.js';
import { makeNightRoom, DEFAULT_FIXTURE_NOW } from '../fixtures/roomFixtures.js';
import { ClockSync } from '../../packages/client/src/net/clockSync.js';

interface TestClient {
  socket: Socket;
  session: RoomSessionData;
  snapshots: ClientGameSnapshot[];
  last: ClientGameSnapshot | null;
}

const activeServers: BuiltServer[] = [];
const activeSockets: Socket[] = [];

afterEach(async () => {
  while (activeSockets.length > 0) {
    activeSockets.pop()?.disconnect();
  }
  while (activeServers.length > 0) {
    await activeServers.pop()?.close();
  }
});

async function startServer() {
  const config = loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '0',
    LOG_LEVEL: 'silent',
  });
  const server = await buildServer({
    config,
    clientDistDir: '/nonexistent-client-dist',
  });
  activeServers.push(server);
  await server.app.listen({ host: '127.0.0.1', port: 0 });
  const addr = server.app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('Invalid address');
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

function emitAck<T = undefined>(socket: Socket, event: string, payload: unknown = {}): Promise<AckResponse<T>> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res: AckResponse<T>) => resolve(res));
  });
}

async function connectSocket(baseUrl: string): Promise<Socket> {
  const socket = ioClient(baseUrl, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  activeSockets.push(socket);
  await new Promise<void>((res, rej) => {
    socket.once('connect', () => res());
    socket.once('connect_error', rej);
  });
  return socket;
}

async function createRoom(baseUrl: string, count: number, configPatch: Record<string, unknown> = {}) {
  const clients: TestClient[] = [];
  for (let i = 0; i < count; i++) {
    const socket = await connectSocket(baseUrl);
    const client: TestClient = {
      socket,
      session: { roomCode: '', playerId: '', sessionToken: '' },
      snapshots: [],
      last: null,
    };
    socket.on(SERVER_EVENTS.STATE_SNAPSHOT, (snap: ClientGameSnapshot) => {
      client.snapshots.push(snap);
      client.last = snap;
    });
    clients.push(client);
  }
  const host = clients[0]!;
  const cr = await emitAck<RoomSessionData>(host.socket, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Host' });
  expect(cr.ok).toBe(true);
  if (!cr.ok || !cr.data) throw new Error('room:create failed');
  host.session = cr.data;
  for (let i = 1; i < count; i++) {
    const jr = await emitAck<RoomSessionData>(clients[i]!.socket, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: host.session.roomCode,
      displayName: `P${i}`,
    });
    expect(jr.ok).toBe(true);
    if (!jr.ok || !jr.data) throw new Error('room:join failed');
    clients[i]!.session = jr.data;
  }
  if (Object.keys(configPatch).length > 0) {
    const cfg = await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, configPatch);
    expect(cfg.ok).toBe(true);
  }
  for (const c of clients) {
    expect((await emitAck(c.socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
  }
  return { host, clients, roomCode: host.session.roomCode };
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Tonight game readiness regressions', () => {
  it('AUD-003: DAY_ANNOUNCEMENT_MS accommodates queued Classic and Funny night-kill narration', () => {
    expect(DAY_ANNOUNCEMENT_MS).toBeGreaterThanOrEqual(13_500);
  });

  it('AUD-002: claimHost rejects connected active Host even 60s after disconnect/away auto-pause', () => {
    const room = makeNightRoom(['VILLAGER', 'KILLER', 'DOCTOR', 'POLICE'], 'KILLER_PHASE');
    room.phase = 'DISCUSSION';
    const hostId = room.playerOrder[0]!;
    const guestId = room.playerOrder[1]!;

    // Host goes away -> auto-pause -> Host returns
    expect(setPlayerPresence(room, hostId, true, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(pauseGame(room, hostId, DEFAULT_FIXTURE_NOW + 100, { byHostDisconnect: true }).ok).toBe(true);
    expect(room.pausedByHostDisconnect).toBe(true);

    // Host returns from away
    const returned = setPlayerPresence(room, hostId, false, DEFAULT_FIXTURE_NOW + 500);
    expect(returned.ok).toBe(true);
    expect(room.pausedByHostDisconnect).toBe(false);
    expect(room.hostDisconnectedAt).toBeNull();
    expect(returned.ok && returned.effects.snapshotAll).toBe(true);

    // Even if flags were still set while Host is connected, claimHost must refuse
    room.pausedByHostDisconnect = true;
    room.hostDisconnectedAt = DEFAULT_FIXTURE_NOW;
    const stealAttempt = claimHost(room, guestId, DEFAULT_FIXTURE_NOW + HOST_CLAIM_UNLOCK_MS + 1000);
    expect(stealAttempt.ok).toBe(false);
  });

  it('AUD-001 & AUD-008: night early submit keeps public phaseVersion uniform and away-resync sends 0 snapshots to sleepers', async () => {
    const { server, baseUrl } = await startServer();
    const { host, clients, roomCode } = await createRoom(baseUrl, 5, {
      killerCount: 1,
      doctorCount: 1,
      policeCount: 1,
      wakeBufferSec: 2,
      nightActionSec: 12,
    });
    expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {})).ok).toBe(true);
    await Promise.all(clients.map((c) => emitAck(c.socket, CLIENT_EVENTS.ROLE_ACK, {})));
    await delay(50);

    // Force night queue into KILLER_PHASE via internal timeout trigger
    const nightStartV = host.last!.phaseVersion;
    const room = server.roomStore.get(roomCode)!;
    room.night = null;
    // Advance NIGHT_START -> first role phase using host pause/resume or just expire timer directly
    const { advancePhaseOnTimeout } = await import('../../packages/server/src/engine/gameEngine.js');
    const step1 = advancePhaseOnTimeout(room, room.phaseVersion, Date.now());
    expect(step1.ok).toBe(true);
    const activePhase = room.phase;
    const versionAtPhaseStart = room.phaseVersion;
    expect(versionAtPhaseStart).toBe(nightStartV + 1);

    // Broadcast updated snapshot to all clients
    for (const c of clients) {
      c.snapshots.length = 0;
    }

    const killer = clients.find((c) => room.players[c.session.playerId]?.role === 'KILLER')!;
    const doctor = clients.find((c) => room.players[c.session.playerId]?.role === 'DOCTOR')!;
    const police = clients.find((c) => room.players[c.session.playerId]?.role === 'POLICE')!;
    const sleeper = clients.find((c) => room.players[c.session.playerId]?.role === 'VILLAGER')!;
    const actor = activePhase === 'KILLER_PHASE' ? killer : activePhase === 'DOCTOR_PHASE' ? doctor : police;

    // AUD-008: actor goes away, then sends same-socket ROOM_RECONNECT -> sleeper gets 0 snapshots
    expect((await emitAck(actor.socket, CLIENT_EVENTS.CLIENT_PRESENCE, { away: true })).ok).toBe(true);
    await delay(50);
    sleeper.snapshots.length = 0;
    expect((await emitAck(actor.socket, CLIENT_EVENTS.ROOM_RECONNECT, actor.session)).ok).toBe(true);
    await delay(80);
    expect(sleeper.snapshots).toHaveLength(0);

    // AUD-001: actor submits early -> public room.phaseVersion MUST NOT increment
    if (activePhase === 'KILLER_PHASE') {
      const targetId = sleeper.session.playerId;
      expect((await emitAck(actor.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId, submit: true })).ok).toBe(true);
    } else if (activePhase === 'DOCTOR_PHASE') {
      expect((await emitAck(actor.socket, CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, { targetId: sleeper.session.playerId })).ok).toBe(true);
    } else {
      expect((await emitAck(actor.socket, CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, { targetId: sleeper.session.playerId })).ok).toBe(true);
    }
    expect(room.phaseVersion).toBe(versionAtPhaseStart);
    expect(room.internalPhaseEndsAt).not.toBeNull();
  });

  it('AUD-006: bogus reconnect spam with victim public playerId does not block legitimate reconnect', async () => {
    const { baseUrl } = await startServer();
    const { clients } = await createRoom(baseUrl, 4);
    const victim = clients[1]!;
    const attacker = await connectSocket(baseUrl);

    const spam = await Promise.all(
      Array.from({ length: 6 }, () =>
        emitAck(attacker, CLIENT_EVENTS.ROOM_RECONNECT, {
          roomCode: victim.session.roomCode,
          playerId: victim.session.playerId,
          sessionToken: 'Z'.repeat(32),
        }),
      ),
    );
    expect(spam.every((r) => !r.ok)).toBe(true);

    const legitSocket = await connectSocket(baseUrl);
    const legitRes = await emitAck(legitSocket, CLIENT_EVENTS.ROOM_RECONNECT, victim.session);
    expect(legitRes.ok).toBe(true);
  });

  it('AUD-007: player leaving in GAME_OVER does not mutate frozen GameOverSummary', async () => {
    const { server, baseUrl } = await startServer();
    const { host, clients, roomCode } = await createRoom(baseUrl, 7, {
      killerCount: 1,
      doctorCount: 1,
      policeCount: 1,
      jesterEnabled: true,
    });
    expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {})).ok).toBe(true);
    await delay(50);

    const room = server.roomStore.get(roomCode)!;
    const jesterClient = clients.find((c) => room.players[c.session.playerId]?.role === 'JESTER')!;
    expect(jesterClient).toBeDefined();

    // Jump straight to GAME_OVER via host:end_game to test frozen summary cleanly
    expect((await emitAck(host.socket, CLIENT_EVENTS.HOST_END_GAME, {})).ok).toBe(true);
    await delay(80);
    expect(host.last?.phase).toBe('GAME_OVER');
    expect(host.last?.gameOver?.players).toHaveLength(7);

    // Jester leaves in GAME_OVER
    expect((await emitAck(jesterClient.socket, CLIENT_EVENTS.ROOM_LEAVE, {})).ok).toBe(true);
    await delay(80);

    expect(host.last?.gameOver?.players).toHaveLength(7);
    expect(host.last?.gameOver?.players.some((p) => p.role === 'JESTER')).toBe(true);
  });

  it('AUD-013: ClockSync ignores RTT outliers once synced', () => {
    const cs = new ClockSync();
    cs.recordRttSample(1000, 1060, 1030 + 200); // 60ms RTT, offset +200ms
    const before = cs.getOffsetMs();
    expect(before).toBe(200);

    // 9.5s spike should be ignored
    const after = cs.recordRttSample(2000, 11500, 6750 + 4000);
    expect(after).toBe(before);
  });

  it('AUD-015: critical mutating actions fail fast when socket is disconnected', async () => {
    const mockEmit = vi.fn();
    const mockSocket = {
      connected: false,
      active: false,
      on: vi.fn(),
      io: { on: vi.fn(), opts: {} },
      emit: mockEmit,
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    vi.resetModules();
    vi.doMock('socket.io-client', () => ({ io: () => mockSocket }));
    const { emitAck: clientEmitAck } = await import('../../packages/client/src/net/socketClient.js');

    for (const [ev, payload] of [
      [CLIENT_EVENTS.ROOM_START, {}],
      [CLIENT_EVENTS.HOST_END_GAME, {}],
      [CLIENT_EVENTS.ROOM_KICK, { targetPlayerId: '00000000-0000-4000-8000-000000000001' }],
      [CLIENT_EVENTS.ROOM_LEAVE, {}],
    ] as const) {
      const res = await clientEmitAck(ev, payload as never);
      expect(res.ok).toBe(false);
    }
    expect(mockEmit).not.toHaveBeenCalled();
    vi.doUnmock('socket.io-client');
  });
});
