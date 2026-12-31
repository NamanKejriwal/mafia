import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type AckResponse,
  type AudioCueDTO,
  type ClientGameSnapshot,
  type RoomSessionData,
  type RoomState,
} from '@mafia/shared';
import { buildServer, type BuiltServer } from '../../packages/server/src/app.js';
import { loadConfig } from '../../packages/server/src/config.js';
import { setNightPhaseOrderOverrideForTesting } from '../../packages/server/src/engine/gameEngine.js';

interface TestClient {
  socket: ClientSocket;
  session: RoomSessionData;
  snapshots: ClientGameSnapshot[];
  lastSnapshot: ClientGameSnapshot | null;
  audioCues: AudioCueDTO[];
}

interface PendingTimer {
  roomCode: string;
  phaseVersion: number;
  durationMs: number;
  onExpire: (room: RoomState, phaseVersion: number, nowMs: number) => void;
}

interface TimerController {
  pending: Map<string, PendingTimer>;
  triggerPhaseExpiry(roomCode: string): void;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function emitAck<T = undefined>(
  socket: ClientSocket,
  event: string,
  payload: unknown = {},
  timeoutMs = 2_000,
): Promise<AckResponse<T>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ack of "${event}"`));
    }, timeoutMs);
    socket.emit(event, payload, (response: AckResponse<T>) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

async function waitForCondition(
  predicate: () => boolean,
  description: string,
  timeoutMs = 2_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(10);
  }
  throw new Error(`Timed out waiting for condition: ${description}`);
}

async function waitForSnapshot(
  client: TestClient,
  predicate: (snap: ClientGameSnapshot) => boolean,
  description: string,
  timeoutMs = 2_000,
): Promise<ClientGameSnapshot> {
  await waitForCondition(
    () => client.lastSnapshot !== null && predicate(client.lastSnapshot),
    description,
    timeoutMs,
  );
  return client.lastSnapshot!;
}

function attachTimerController(server: BuiltServer): TimerController {
  const pending = new Map<string, PendingTimer>();
  const origSchedule = server.timerScheduler.schedule.bind(server.timerScheduler);
  const origCancel = server.timerScheduler.cancel.bind(server.timerScheduler);

  server.timerScheduler.schedule = (roomCode, phaseVersion, durationMs, onExpire) => {
    const key = roomCode.toUpperCase();
    origSchedule(roomCode, phaseVersion, durationMs, onExpire);
    pending.set(key, { roomCode: key, phaseVersion, durationMs, onExpire });
  };

  server.timerScheduler.cancel = (roomCode) => {
    pending.delete(roomCode.toUpperCase());
    origCancel(roomCode);
  };

  return {
    pending,
    triggerPhaseExpiry(roomCode: string) {
      const key = roomCode.toUpperCase();
      const entry = pending.get(key);
      if (!entry) {
        throw new Error(`No pending phase timer for room ${key}`);
      }
      const room = server.roomStore.get(key);
      if (!room) {
        throw new Error(`Room ${key} not found`);
      }
      pending.delete(key);
      origCancel(key);
      entry.onExpire(
        room,
        entry.phaseVersion,
        room.internalPhaseEndsAt ?? room.phaseEndsAt ?? Date.now(),
      );
    },
  };
}

describe('Integration: multi-client Jester lifecycle over Socket.IO', () => {
  let servers: BuiltServer[];
  let sockets: ClientSocket[];

  beforeEach(() => {
    setNightPhaseOrderOverrideForTesting(['KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE']);
    servers = [];
    sockets = [];
  });

  afterEach(async () => {
    setNightPhaseOrderOverrideForTesting(null);
    for (const sock of sockets) {
      if (sock.connected) {
        sock.disconnect();
      }
      sock.removeAllListeners();
    }
    for (const srv of servers) {
      await srv.close();
    }
  });

  async function createTestServer(): Promise<{
    server: BuiltServer;
    baseUrl: string;
    timers: TimerController;
  }> {
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
    });
    const server = await buildServer({
      config,
      clientDistDir: '/nonexistent-client-dist',
    });
    servers.push(server);
    const timers = attachTimerController(server);

    await server.app.listen({ host: '127.0.0.1', port: 0 });
    const address = server.app.server.address() as AddressInfo;
    return { server, baseUrl: `http://127.0.0.1:${address.port}`, timers };
  }

  async function connectSocket(baseUrl: string): Promise<ClientSocket> {
    const socket = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', (err) => reject(err));
    });
    return socket;
  }

  function attachListeners(client: TestClient): void {
    client.socket.on(SERVER_EVENTS.STATE_SNAPSHOT, (snap: ClientGameSnapshot) => {
      client.snapshots.push(snap);
      client.lastSnapshot = snap;
    });
    client.socket.on(SERVER_EVENTS.AUDIO_CUE, (cue: AudioCueDTO) => {
      client.audioCues.push(cue);
    });
  }

  async function createRoomWithPlayers(baseUrl: string, count: number): Promise<TestClient[]> {
    const clients: TestClient[] = [];

    const hostSocket = await connectSocket(baseUrl);
    const hostClient: TestClient = {
      socket: hostSocket,
      session: { roomCode: '', playerId: '', sessionToken: '' },
      snapshots: [],
      lastSnapshot: null,
      audioCues: [],
    };
    attachListeners(hostClient);

    const createAck = await emitAck<RoomSessionData>(hostSocket, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'Host',
    });
    expect(createAck.ok).toBe(true);
    if (!createAck.ok || !createAck.data) throw new Error('Failed to create room');
    hostClient.session = createAck.data;
    clients.push(hostClient);

    for (let i = 2; i <= count; i += 1) {
      const sock = await connectSocket(baseUrl);
      const client: TestClient = {
        socket: sock,
        session: { roomCode: '', playerId: '', sessionToken: '' },
        snapshots: [],
        lastSnapshot: null,
        audioCues: [],
      };
      attachListeners(client);

      const joinAck = await emitAck<RoomSessionData>(sock, CLIENT_EVENTS.ROOM_JOIN, {
        roomCode: hostClient.session.roomCode,
        displayName: `Player${i}`,
      });
      expect(joinAck.ok).toBe(true);
      if (!joinAck.ok || !joinAck.data) throw new Error(`Player${i} failed to join`);
      client.session = joinAck.data;
      clients.push(client);
    }

    await Promise.all(
      clients.map((c) =>
        waitForSnapshot(c, (s) => s.players.length === count, `${c.session.playerId} sees ${count} players`),
      ),
    );
    return clients;
  }

  async function reconnectClient(baseUrl: string, prior: TestClient): Promise<TestClient> {
    const nextSocket = await connectSocket(baseUrl);
    const reconnected: TestClient = {
      socket: nextSocket,
      session: prior.session,
      snapshots: [],
      lastSnapshot: null,
      audioCues: [],
    };
    attachListeners(reconnected);

    const ack = await emitAck(nextSocket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode: prior.session.roomCode,
      playerId: prior.session.playerId,
      sessionToken: prior.session.sessionToken,
    });
    expect(ack.ok).toBe(true);
    await waitForSnapshot(reconnected, () => true, 'reconnected snapshot');
    return reconnected;
  }

  it('broadcasts Jester toggle, auto-disables on leave and kick with host-only authoritative notice, and syncs across reconnect', async () => {
    const { server, baseUrl } = await createTestServer();
    const clients = await createRoomWithPlayers(baseUrl, 7);
    const host = clients[0]!;
    const guests = clients.slice(1);
    const roomCode = host.session.roomCode;

    // Non-host cannot toggle Jester
    const forbiddenAck = await emitAck(guests[0]!.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      jesterEnabled: true,
    });
    expect(forbiddenAck.ok).toBe(false);
    if (!forbiddenAck.ok) {
      expect(forbiddenAck.code).toBe('FORBIDDEN_HOST_ONLY');
    }

    // a. Host enables Jester -> all 7 connected clients receive jesterEnabled: true
    const enableAck = await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      jesterEnabled: true,
    });
    expect(enableAck.ok).toBe(true);
    await Promise.all(
      clients.map((c) =>
        waitForSnapshot(c, (s) => s.config.jesterEnabled === true, 'client sees jesterEnabled=true'),
      ),
    );
    expect(host.lastSnapshot?.jesterAutoDisabledAt).toBeUndefined();

    // b. Guest leaves (7 -> 6) -> all 6 remaining clients see jesterEnabled: false; only host sees jesterAutoDisabledAt
    const departingGuest = guests.pop()!;
    const leaveAck = await emitAck(departingGuest.socket, CLIENT_EVENTS.ROOM_LEAVE, {});
    expect(leaveAck.ok).toBe(true);

    const remaining = [host, ...guests];
    await Promise.all(
      remaining.map((c) =>
        waitForSnapshot(
          c,
          (s) => s.players.length === 6 && s.config.jesterEnabled === false,
          'client sees auto-disable after leave',
        ),
      ),
    );
    const leaveDisabledAt = host.lastSnapshot?.jesterAutoDisabledAt;
    expect(typeof leaveDisabledAt).toBe('number');
    for (const guest of guests) {
      expect(guest.lastSnapshot?.jesterAutoDisabledAt).toBeUndefined();
    }

    // c. 7th player joins -> clears jesterAutoDisabledAt; Host re-enables Jester -> kicks a guest (7 -> 6)
    const replacementSock = await connectSocket(baseUrl);
    const replacement: TestClient = {
      socket: replacementSock,
      session: { roomCode: '', playerId: '', sessionToken: '' },
      snapshots: [],
      lastSnapshot: null,
      audioCues: [],
    };
    attachListeners(replacement);
    const rejoinAck = await emitAck<RoomSessionData>(replacementSock, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode,
      displayName: 'Newcomer',
    });
    expect(rejoinAck.ok).toBe(true);
    if (!rejoinAck.ok || !rejoinAck.data) throw new Error('Replacement failed to join');
    replacement.session = rejoinAck.data;

    await waitForSnapshot(
      host,
      (s) => s.players.length === 7 && s.jesterAutoDisabledAt === undefined,
      'host notice clears when 7th player joins',
    );
    server.rateLimiter.cleanup(`player:${roomCode}:${host.session.playerId}`);
    const reEnableAck = await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      jesterEnabled: true,
    });
    expect(reEnableAck.ok).toBe(true);
    await waitForSnapshot(
      replacement,
      (s) => s.config.jesterEnabled === true,
      'replacement sees jesterEnabled=true',
    );

    const kickAck = await emitAck(host.socket, CLIENT_EVENTS.ROOM_KICK, {
      targetPlayerId: replacement.session.playerId,
    });
    expect(kickAck.ok).toBe(true);
    await Promise.all(
      remaining.map((c) =>
        waitForSnapshot(
          c,
          (s) => s.players.length === 6 && s.config.jesterEnabled === false,
          'client sees auto-disable after kick',
        ),
      ),
    );
    expect(typeof host.lastSnapshot?.jesterAutoDisabledAt).toBe('number');
    expect(host.lastSnapshot!.jesterAutoDisabledAt!).toBeGreaterThanOrEqual(leaveDisabledAt!);
    for (const guest of guests) {
      expect(guest.lastSnapshot?.jesterAutoDisabledAt).toBeUndefined();
    }

    // d (lobby). Host disconnects while room has 7 with Jester ON, guest leaves -> Host reconnects and receives authoritative auto-disable notice
    const seventhSock = await connectSocket(baseUrl);
    const seventh: TestClient = {
      socket: seventhSock,
      session: { roomCode: '', playerId: '', sessionToken: '' },
      snapshots: [],
      lastSnapshot: null,
      audioCues: [],
    };
    attachListeners(seventh);
    const seventhJoin = await emitAck<RoomSessionData>(seventhSock, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode,
      displayName: 'Seventh',
    });
    expect(seventhJoin.ok).toBe(true);
    if (!seventhJoin.ok || !seventhJoin.data) throw new Error('Seventh failed to join');
    seventh.session = seventhJoin.data;

    await waitForSnapshot(host, (s) => s.players.length === 7, 'host sees 7 players');
    server.rateLimiter.cleanup(`player:${roomCode}:${host.session.playerId}`);
    expect(
      (await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, { jesterEnabled: true })).ok,
    ).toBe(true);
    await waitForSnapshot(seventh, (s) => s.config.jesterEnabled === true, 'seventh sees jester ON');

    host.socket.disconnect();
    await waitForCondition(
      () => server.roomStore.get(roomCode)?.players[host.session.playerId]?.isConnected === false,
      'host marked disconnected',
    );
    expect((await emitAck(seventh.socket, CLIENT_EVENTS.ROOM_LEAVE, {})).ok).toBe(true);
    await delay(30);

    const reconnectedHost = await reconnectClient(baseUrl, host);
    expect(reconnectedHost.lastSnapshot?.players).toHaveLength(6);
    expect(reconnectedHost.lastSnapshot?.config.jesterEnabled).toBe(false);
    expect(typeof reconnectedHost.lastSnapshot?.jesterAutoDisabledAt).toBe('number');
  });

  it('syncs Jester reconnect state in active match and broadcasts GAME_OVER + single host-only JESTER_WINS audio cue on daytime vote-out', async () => {
    const { server, baseUrl, timers } = await createTestServer();
    const clients = await createRoomWithPlayers(baseUrl, 7);
    const host = clients[0]!;
    const roomCode = host.session.roomCode;

    // Enable Jester and start 7-player match
    expect(
      (await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, { jesterEnabled: true })).ok,
    ).toBe(true);
    await waitForSnapshot(host, (s) => s.config.jesterEnabled === true, 'host sees jester ON');

    expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {})).ok).toBe(true);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'ROLE_REVEAL', 'ROLE_REVEAL')),
    );

    const findClientByRole = (role: string): TestClient => {
      const found = clients.find((c) => c.lastSnapshot?.me.role === role);
      if (!found) throw new Error(`Missing client with role ${role}`);
      return found;
    };

    const jesterClient = findClientByRole('JESTER');
    const killerClient = findClientByRole('KILLER');
    const doctorClient = findClientByRole('DOCTOR');
    const policeClient = findClientByRole('POLICE');

    // All players acknowledge roles -> NIGHT_START
    for (const c of clients) {
      expect((await emitAck(c.socket, CLIENT_EVENTS.ROLE_ACK, {})).ok).toBe(true);
    }
    await waitForSnapshot(host, (s) => s.phase === 'NIGHT_START', 'NIGHT_START');

    // d (active match). Disconnect and reconnect Jester client -> preserves role, team, config, no private leaks
    jesterClient.socket.disconnect();
    await waitForCondition(
      () =>
        server.roomStore.get(roomCode)?.players[jesterClient.session.playerId]?.isConnected ===
        false,
      'jester marked disconnected',
    );
    const reconnectedJester = await reconnectClient(baseUrl, jesterClient);
    expect(reconnectedJester.lastSnapshot?.phase).toBe('NIGHT_START');
    expect(reconnectedJester.lastSnapshot?.config.jesterEnabled).toBe(true);
    expect(reconnectedJester.lastSnapshot?.me.role).toBe('JESTER');
    expect(reconnectedJester.lastSnapshot?.me.team).toBe('JESTER');
    expect(reconnectedJester.lastSnapshot?.me.fellowKillerIds).toBeUndefined();
    expect(reconnectedJester.lastSnapshot?.me.myInvestigations).toBeUndefined();

    const activeClients = clients.map((c) => (c === jesterClient ? reconnectedJester : c));

    // Advance Night 1: Killer targets Jester, Doctor saves Jester (no death), Police investigates Jester (isKiller: false)
    timers.triggerPhaseExpiry(roomCode); // KILLER_PHASE
    await waitForSnapshot(killerClient, (s) => s.phase === 'KILLER_PHASE', 'KILLER_PHASE');
    expect(
      (
        await emitAck(killerClient.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
          targetId: reconnectedJester.session.playerId,
          submit: true,
        })
      ).ok,
    ).toBe(true);
    timers.triggerPhaseExpiry(roomCode); // NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DOCTOR_PHASE
    await waitForSnapshot(doctorClient, (s) => s.phase === 'DOCTOR_PHASE', 'DOCTOR_PHASE');
    expect(
      (
        await emitAck(doctorClient.socket, CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, {
          targetId: reconnectedJester.session.playerId,
        })
      ).ok,
    ).toBe(true);
    timers.triggerPhaseExpiry(roomCode); // NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // POLICE_PHASE
    await waitForSnapshot(policeClient, (s) => s.phase === 'POLICE_PHASE', 'POLICE_PHASE');
    expect(
      (
        await emitAck(policeClient.socket, CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, {
          targetId: reconnectedJester.session.playerId,
        })
      ).ok,
    ).toBe(true);
    timers.triggerPhaseExpiry(roomCode); // NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DAY_ANNOUNCEMENT
    await waitForSnapshot(host, (s) => s.phase === 'DAY_ANNOUNCEMENT', 'DAY_ANNOUNCEMENT');

    timers.triggerPhaseExpiry(roomCode); // DISCUSSION
    await waitForSnapshot(host, (s) => s.phase === 'DISCUSSION', 'DISCUSSION');
    expect((await emitAck(host.socket, CLIENT_EVENTS.HOST_END_DISCUSSION, {})).ok).toBe(true);
    await Promise.all(
      activeClients.map((c) => waitForSnapshot(c, (s) => s.phase === 'VOTING', 'VOTING')),
    );

    // Clear prior night audio cues so we strictly assert the victory cue count
    for (const c of activeClients) {
      c.audioCues.length = 0;
    }

    // e. Vote Jester out during daytime -> GAME_OVER + winner JESTER broadcast to all 7 sockets
    const jesterId = reconnectedJester.session.playerId;
    for (const c of activeClients) {
      const targetId = c.session.playerId === jesterId ? host.session.playerId : jesterId;
      // Avoid host self-vote if host happens to be Jester
      const safeTargetId =
        targetId === c.session.playerId ? killerClient.session.playerId : targetId;
      expect(
        (await emitAck(c.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: safeTargetId })).ok,
      ).toBe(true);
    }

    await Promise.all(
      activeClients.map((c) =>
        waitForSnapshot(
          c,
          (s) => s.phase === 'GAME_OVER' && s.gameOver?.winner === 'JESTER',
          'all clients receive GAME_OVER with winner=JESTER',
        ),
      ),
    );

    // Host receives exactly one JESTER_WINS audio cue; non-hosts receive zero
    // Note: if host happens to be the Jester client, host IS reconnectedJester
    const activeHost = activeClients.find((c) => c.lastSnapshot?.me.isHost)!;
    await waitForCondition(
      () => activeHost.audioCues.length >= 1,
      'host receives JESTER_WINS audio cue',
    );
    await delay(100);
    expect(activeHost.audioCues).toHaveLength(1);
    expect(activeHost.audioCues[0]?.cueId).toBe('JESTER_WINS');
    expect(activeHost.audioCues[0]?.fallbackText).toBe('The Jester wins!');

    for (const c of activeClients) {
      if (c === activeHost) continue;
      expect(c.audioCues).toHaveLength(0);
    }

    // Post-victory events cannot overwrite JESTER win
    expect((await emitAck(activeHost.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {})).ok).toBe(false);
    expect(server.roomStore.get(roomCode)?.winner).toBe('JESTER');
  });
});
