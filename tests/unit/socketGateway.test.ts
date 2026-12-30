import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type AckResponse,
  type AudioCueDTO,
  type ClientGameSnapshot,
  type ErrorCode,
  type KillerGridDTO,
  type PoliceResultDTO,
  type RoomSessionData,
  type StateProgressDTO,
} from '@mafia/shared';
import { applyStateProgress } from '../../packages/client/src/store/useGameStore.js';
import { loadConfig } from '../../packages/server/src/config.js';
import { setNightPhaseOrderOverrideForTesting } from '../../packages/server/src/engine/gameEngine.js';
import { AudioCueDispatcher } from '../../packages/server/src/services/audioCueDispatcher.js';
import { SessionManager } from '../../packages/server/src/services/sessionManager.js';
import { TimerScheduler } from '../../packages/server/src/services/timerScheduler.js';
import { RateLimiter } from '../../packages/server/src/socket/rateLimiter.js';
import {
  attachSocketGateway,
  type SocketGatewayHandle,
} from '../../packages/server/src/socket/socketGateway.js';
import { InMemoryRoomStore } from '../../packages/server/src/store/inMemoryRoomStore.js';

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

function waitForEvent<T>(socket: ClientSocket, event: string, timeoutMs = 2_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('SocketGateway', () => {
  beforeEach(() => {
    setNightPhaseOrderOverrideForTesting(['KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE']);
  });

  afterEach(() => {
    setNightPhaseOrderOverrideForTesting(null);
  });
  let httpServer: http.Server;
  let store: InMemoryRoomStore;
  let sessionManager: SessionManager;
  let timerScheduler: TimerScheduler;
  let rateLimiter: RateLimiter;
  let rateLimitNow: number;
  let gateway: SocketGatewayHandle;
  let baseUrl: string;
  let clients: ClientSocket[];

  beforeEach(async () => {
    clients = [];
    rateLimitNow = 1_700_000_000_000;
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      HOST_DISCONNECT_PAUSE_MS: '80',
    });
    store = new InMemoryRoomStore();
    timerScheduler = new TimerScheduler({ getRoom: (code) => store.get(code) });
    sessionManager = new SessionManager(store);
    rateLimiter = new RateLimiter(() => rateLimitNow);
    httpServer = http.createServer();

    gateway = attachSocketGateway(httpServer, {
      config,
      roomStore: store,
      sessionManager,
      timerScheduler,
      audioCueDispatcher: new AudioCueDispatcher(),
      rateLimiter,
    });

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    for (const c of clients) {
      if (c.connected) {
        c.disconnect();
      }
      c.removeAllListeners();
    }
    sessionManager.stopJanitor();
    timerScheduler.clearAll();
    await gateway.close();
    await new Promise<void>((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close(() => resolve());
    });
  });

  async function connectClient(): Promise<ClientSocket> {
    const client = ioClient(baseUrl, {
      transports: ['websocket'],
      autoConnect: true,
      reconnection: false,
    });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 2_000);
      client.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      client.once('connect_error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    return client;
  }

  async function createAndJoin(count: number): Promise<Array<{ socket: ClientSocket; session: RoomSessionData; lastSnapshot: ClientGameSnapshot | null }>> {
    const entries: Array<{ socket: ClientSocket; session: RoomSessionData; lastSnapshot: ClientGameSnapshot | null }> = [];
    const hostSocket = await connectClient();
    const hostEntry: { socket: ClientSocket; session: RoomSessionData; lastSnapshot: ClientGameSnapshot | null } = {
      socket: hostSocket,
      session: { roomCode: '', playerId: '', sessionToken: '' },
      lastSnapshot: null,
    };
    hostSocket.on(SERVER_EVENTS.STATE_SNAPSHOT, (snap: ClientGameSnapshot) => {
      hostEntry.lastSnapshot = snap;
    });
    hostSocket.on(SERVER_EVENTS.STATE_PROGRESS, (progress: StateProgressDTO) => {
      if (hostEntry.lastSnapshot) {
        hostEntry.lastSnapshot = applyStateProgress(hostEntry.lastSnapshot, progress) ?? hostEntry.lastSnapshot;
      }
    });
    const createRes = await emitAck<RoomSessionData>(hostSocket, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'Host',
    });
    expect(createRes.ok).toBe(true);
    if (!createRes.ok || !createRes.data) throw new Error('room:create failed');
    hostEntry.session = createRes.data;
    entries.push(hostEntry);

    for (let i = 2; i <= count; i++) {
      const sock = await connectClient();
      const entry: { socket: ClientSocket; session: RoomSessionData; lastSnapshot: ClientGameSnapshot | null } = {
        socket: sock,
        session: { roomCode: '', playerId: '', sessionToken: '' },
        lastSnapshot: null,
      };
      sock.on(SERVER_EVENTS.STATE_SNAPSHOT, (snap: ClientGameSnapshot) => {
        entry.lastSnapshot = snap;
      });
      sock.on(SERVER_EVENTS.STATE_PROGRESS, (progress: StateProgressDTO) => {
        if (entry.lastSnapshot) {
          entry.lastSnapshot = applyStateProgress(entry.lastSnapshot, progress) ?? entry.lastSnapshot;
        }
      });
      const joinRes = await emitAck<RoomSessionData>(sock, CLIENT_EVENTS.ROOM_JOIN, {
        roomCode: hostEntry.session.roomCode,
        displayName: `Player${i}`,
      });
      expect(joinRes.ok).toBe(true);
      if (!joinRes.ok || !joinRes.data) throw new Error('room:join failed');
      entry.session = joinRes.data;
      entries.push(entry);
    }

    await delay(20);
    return entries;
  }

  it('creates and joins room, pushes projected snapshots, and guards INVALID_PAYLOAD, UNAUTHORIZED, and RATE_LIMITED', async () => {
    const anon = await connectClient();

    // Invalid payload
    const badPayload = await emitAck(anon, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'x' });
    expect(badPayload).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' });

    // Unauthenticated mutating event
    const unauth = await emitAck(anon, CLIENT_EVENTS.ROOM_START, {});
    expect(unauth).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });

    // Create + join
    const [host, p2] = await createAndJoin(2);
    expect(host!.lastSnapshot?.me.isHost).toBe(true);
    expect(p2!.lastSnapshot?.me.isHost).toBe(false);
    expect(JSON.stringify(host!.lastSnapshot)).not.toContain('sessionTokenHash');
    expect(JSON.stringify(p2!.lastSnapshot)).not.toContain('sessionTokenHash');

    // Rate limit burst on default bucket (5 allowed, 6th rejected)
    const burstSock = await connectClient();
    const results: AckResponse[] = [];
    for (let i = 0; i < 6; i++) {
      results.push(await emitAck(burstSock, CLIENT_EVENTS.ROOM_CREATE, { displayName: `B${i}` }));
    }
    const rateLimited = results.filter((r) => !r.ok && r.code === 'RATE_LIMITED');
    expect(rateLimited.length).toBeGreaterThanOrEqual(1);
  });

  it('defaults guests to ready, allows hold-on (not ready), and preserves readiness across disconnect', async () => {
    const players = await createAndJoin(4);
    const host = players[0]!;
    const guest = players[3]!;
    const start = () => emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    const ready = (socket: ClientSocket, value: boolean) =>
      emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: value });
    expect(await emitAck(host.socket, CLIENT_EVENTS.ROOM_READY, {
      ready: true, playerId: guest.session.playerId,
    })).toMatchObject({ code: 'INVALID_PAYLOAD' });
    // Guests join ready by default
    await expect.poll(() => host.lastSnapshot?.players.filter((p) => p.lobbyReady).length).toBe(3);
    expect(host.lastSnapshot?.players[0]).not.toHaveProperty('lobbyReady');
    // Tapping "Hold on (not ready)" blocks start
    expect((await ready(guest.socket, false)).ok).toBe(true);
    expect(await start()).toMatchObject({ code: 'PLAYERS_NOT_READY' });
    expect((await ready(guest.socket, true)).ok).toBe(true);
    rateLimitNow += 2_000;
    // Brief disconnect still blocks start while offline, but preserves server lobbyReady=true
    guest.socket.disconnect();
    await expect.poll(() => host.lastSnapshot?.players[3]?.isConnected).toBe(false);
    expect(await start()).toMatchObject({ code: 'PLAYERS_NOT_READY' });
    const room = store.get(host.session.roomCode)!;
    expect(room.players[guest.session.playerId]?.lobbyReady).toBe(true);
  });

  it('runs start -> role:ack -> NIGHT_START with Host-only audio:cue and role-scoped killer grid / police result', async () => {
    const players = await createAndJoin(5);
    const host = players[0]!;
    const roomCode = host.session.roomCode;

    const hostAudio: AudioCueDTO[] = [];
    const nonHostAudio: AudioCueDTO[] = [];
    host.socket.on(SERVER_EVENTS.AUDIO_CUE, (cue: AudioCueDTO) => hostAudio.push(cue));
    for (const p of players.slice(1)) {
      p.socket.on(SERVER_EVENTS.AUDIO_CUE, (cue: AudioCueDTO) => nonHostAudio.push(cue));
    }

    const killerGridsByPlayer = new Map<string, KillerGridDTO[]>();
    const policeResultsByPlayer = new Map<string, PoliceResultDTO[]>();
    for (const p of players) {
      const grids: KillerGridDTO[] = [];
      const polRes: PoliceResultDTO[] = [];
      killerGridsByPlayer.set(p.session.playerId, grids);
      policeResultsByPlayer.set(p.session.playerId, polRes);
      p.socket.on(SERVER_EVENTS.KILLER_GRID_UPDATE, (g: KillerGridDTO) => grids.push(g));
      p.socket.on(SERVER_EVENTS.POLICE_RESULT, (r: PoliceResultDTO) => polRes.push(r));
    }

    // Configure 1K/1D/1P + fast start
    const cfgRes = await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      killerCount: 1,
      doctorCount: 1,
      policeCount: 1,
      wakeBufferSec: 3,
      nightActionSec: 15,
    });
    expect(cfgRes.ok).toBe(true);

    for (const socket of players.slice(1).map((p) => p.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    const startRes = await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    expect(startRes.ok).toBe(true);
    await delay(25);

    const room = store.get(roomCode)!;
    const killerEntry = players.find((p) => p.lastSnapshot?.me.role === 'KILLER')!;
    const doctorEntry = players.find((p) => p.lastSnapshot?.me.role === 'DOCTOR')!;
    const policeEntry = players.find((p) => p.lastSnapshot?.me.role === 'POLICE')!;
    const villagerEntry = players.find((p) => p.lastSnapshot?.me.role === 'VILLAGER')!;
    expect(killerEntry).toBeDefined();
    expect(doctorEntry).toBeDefined();
    expect(policeEntry).toBeDefined();
    expect(villagerEntry).toBeDefined();

    // Everyone acks role -> transitions to NIGHT_START + Host receives NIGHT_FALL audio:cue
    for (const p of players) {
      const ackRes = await emitAck(p.socket, CLIENT_EVENTS.ROLE_ACK, {});
      expect(ackRes.ok).toBe(true);
    }
    await delay(25);
    expect(room.phase).toBe('NIGHT_START');
    expect(hostAudio.some((c) => c.cueId === 'NIGHT_FALL')).toBe(true);
    expect(nonHostAudio).toHaveLength(0);

    // Advance rate-limit window between multi-step Host control transitions in the same test
    rateLimitNow += 2_000;

    // Move room deterministically to KILLER_PHASE via pause + force_advance so test doesn't wait 3s
    const p1 = await emitAck(host.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    expect(p1.ok).toBe(true);
    const fa1 = await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(fa1.ok).toBe(true);
    await delay(25);
    expect(room.phase).toBe('KILLER_PHASE');

    // Clear initial grid notifications
    for (const arr of killerGridsByPlayer.values()) arr.length = 0;

    // Killer selects & submits Villager with signal chip
    const kSel = await emitAck(killerEntry.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: villagerEntry.session.playerId,
      signal: 'POLICE_Q',
      submit: true,
    });
    expect(kSel.ok).toBe(true);
    await delay(25);

    expect(killerGridsByPlayer.get(killerEntry.session.playerId)!.length).toBeGreaterThanOrEqual(1);
    expect(killerGridsByPlayer.get(doctorEntry.session.playerId)!).toHaveLength(0);
    expect(killerGridsByPlayer.get(policeEntry.session.playerId)!).toHaveLength(0);
    expect(killerGridsByPlayer.get(villagerEntry.session.playerId)!).toHaveLength(0);

    // Reconnecting Killer in KILLER_PHASE gets killer:grid_update re-pushed and supersedes old tab
    const killerTab2 = await connectClient();
    const supersededPromise = waitForEvent<{ reason: string }>(
      killerEntry.socket,
      SERVER_EVENTS.SESSION_SUPERSEDED,
    );
    const tab2GridPromise = waitForEvent<KillerGridDTO>(
      killerTab2,
      SERVER_EVENTS.KILLER_GRID_UPDATE,
    );
    const reconRes = await emitAck(killerTab2, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: killerEntry.session.playerId,
      sessionToken: killerEntry.session.sessionToken,
    });
    expect(reconRes.ok).toBe(true);
    expect(await supersededPromise).toEqual({ reason: 'NEW_TAB_CONNECTED' });
    const rePushedGrid = await tab2GridPromise;
    expect(rePushedGrid.isLocked).toBe(true);

    // Track active Host socket in case Host was randomly dealt KILLER and superseded above
    const activeHostSocket =
      killerEntry.session.playerId === host.session.playerId ? killerTab2 : host.socket;

    // Advance through 8s NIGHT_SLEEP to DOCTOR_PHASE -> NIGHT_SLEEP -> POLICE_PHASE
    rateLimitNow += 2_000;
    await emitAck(activeHostSocket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(activeHostSocket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('NIGHT_SLEEP');
    await emitAck(activeHostSocket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(activeHostSocket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('DOCTOR_PHASE');
    rateLimitNow += 2_000;
    await emitAck(activeHostSocket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(activeHostSocket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('NIGHT_SLEEP');
    await emitAck(activeHostSocket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(activeHostSocket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('POLICE_PHASE');

    // Police investigates Killer -> private police:result to Police only
    const polConfirm = await emitAck(policeEntry.socket, CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, {
      targetId: killerEntry.session.playerId,
    });
    expect(polConfirm.ok).toBe(true);
    await delay(25);
    expect(policeResultsByPlayer.get(policeEntry.session.playerId)!).toEqual([
      expect.objectContaining({
        targetId: killerEntry.session.playerId,
        isKiller: true,
      }),
    ]);
    expect(policeResultsByPlayer.get(doctorEntry.session.playerId)!).toHaveLength(0);
    expect(policeResultsByPlayer.get(villagerEntry.session.playerId)!).toHaveLength(0);

    // Reconnecting Police in POLICE_PHASE gets police:result re-pushed
    const policeTab2 = await connectClient();
    const rePolResultPromise = waitForEvent<PoliceResultDTO>(
      policeTab2,
      SERVER_EVENTS.POLICE_RESULT,
    );
    const polRecon = await emitAck(policeTab2, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: policeEntry.session.playerId,
      sessionToken: policeEntry.session.sessionToken,
    });
    expect(polRecon.ok).toBe(true);
    expect(await rePolResultPromise).toMatchObject({
      targetId: killerEntry.session.playerId,
      isKiller: true,
    });
  });

  it('kicks player from socketIndex, emits error:action, and rejects reconnect with UNAUTHORIZED', async () => {
    const [host, victim] = await createAndJoin(2);
    const errorPromise = waitForEvent<{ code: ErrorCode; message: string }>(
      victim!.socket,
      SERVER_EVENTS.ERROR_ACTION,
    );

    const kickRes = await emitAck(host!.socket, CLIENT_EVENTS.ROOM_KICK, {
      targetPlayerId: victim!.session.playerId,
    });
    expect(kickRes.ok).toBe(true);
    expect((await errorPromise).code).toBe('UNAUTHORIZED');
    expect(sessionManager.getContextBySocket(victim!.socket.id!)).toBeUndefined();

    const reconRes = await emitAck(victim!.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode: host!.session.roomCode,
      playerId: victim!.session.playerId,
      sessionToken: victim!.session.sessionToken,
    });
    expect(reconRes).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
  });

  it('auto-pauses room when Host disconnects past grace period and does not replay stale audio cues on reconnect', async () => {
    const players = await createAndJoin(4);
    const host = players[0]!;
    const p2 = players[1]!;
    const roomCode = host.session.roomCode;

    for (const socket of players.slice(1).map((p) => p.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    const startRes = await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    expect(startRes.ok).toBe(true);
    await delay(25);

    const room = store.get(roomCode)!;
    // Host disconnects -> grace period is 80ms in test config
    host.socket.disconnect();
    await delay(140);

    expect(room.isPaused).toBe(true);
    expect(room.pausedByHostDisconnect).toBe(true);
    expect(p2.lastSnapshot?.isPaused).toBe(true);
    expect(p2.lastSnapshot?.pausedByHostDisconnect).toBe(true);

    // Reconnect Host: should NOT replay stale audio cues
    const hostTab2 = await connectClient();
    const cuesAfterReconnect: AudioCueDTO[] = [];
    hostTab2.on(SERVER_EVENTS.AUDIO_CUE, (cue: AudioCueDTO) => cuesAfterReconnect.push(cue));
    const reconRes = await emitAck(hostTab2, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: host.session.playerId,
      sessionToken: host.session.sessionToken,
    });
    expect(reconRes.ok).toBe(true);
    await delay(30);
    expect(cuesAfterReconnect).toHaveLength(0);

    // Host can resume cleanly
    const resumeRes = await emitAck(hostTab2, CLIENT_EVENTS.HOST_RESUME, {});
    expect(resumeRes.ok).toBe(true);
    expect(room.isPaused).toBe(false);
    expect(room.pausedByHostDisconnect).toBe(false);
  });

  it('cancels Host auto-pause when Host reconnects before grace period expires', async () => {
    const players = await createAndJoin(4);
    const host = players[0]!;
    const roomCode = host.session.roomCode;

    for (const socket of players.slice(1).map((p) => p.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    await delay(20);

    const room = store.get(roomCode)!;
    host.socket.disconnect();
    await delay(20);

    const hostTab2 = await connectClient();
    const reconRes = await emitAck(hostTab2, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: host.session.playerId,
      sessionToken: host.session.sessionToken,
    });
    expect(reconRes.ok).toBe(true);

    await delay(100);
    expect(room.isPaused).toBe(false);
    expect(room.pausedByHostDisconnect).toBe(false);
  });

  it('detaches socket from prior room and :killers channel on cross-room room:create/join/reconnect', async () => {
    const playersA = await createAndJoin(4);
    const hostA = playersA[0]!;
    const roomCodeA = hostA.session.roomCode;

    await emitAck(hostA.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      killerCount: 1,
      doctorCount: 1,
      policeCount: 0,
      wakeBufferSec: 3,
      nightActionSec: 15,
    });
    for (const socket of playersA.slice(1).map((p) => p.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    await emitAck(hostA.socket, CLIENT_EVENTS.ROOM_START, {});
    await delay(25);
    const roomA = store.get(roomCodeA)!;

    // Pick a non-Host Killer (or use Host as Killer and verify auto-pause too)
    const killerEntry = playersA.find((p) => p.lastSnapshot?.me.role === 'KILLER')!;
    const villagerEntry = playersA.find((p) => p.lastSnapshot?.me.role === 'VILLAGER')!;
    const peerA = playersA.find((p) => p.session.playerId !== killerEntry.session.playerId)!;

    // Failed join must NOT detach killerEntry from Room A
    const badJoin = await emitAck(killerEntry.socket, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: 'ZZZZZ',
      displayName: 'StillInA',
    });
    expect(badJoin).toMatchObject({ ok: false, code: 'ROOM_NOT_FOUND' });
    expect(roomA.players[killerEntry.session.playerId]?.isConnected).toBe(true);

    // Move Room A to KILLER_PHASE
    rateLimitNow += 2_000;
    for (const p of playersA) {
      await emitAck(p.socket, CLIENT_EVENTS.ROLE_ACK, {});
    }
    await emitAck(hostA.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(hostA.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    await delay(20);
    expect(roomA.phase).toBe('KILLER_PHASE');

    // Track killer:grid_update received by the switching socket
    const leakedGrids: KillerGridDTO[] = [];
    killerEntry.socket.on(SERVER_EVENTS.KILLER_GRID_UPDATE, (g: KillerGridDTO) => {
      leakedGrids.push(g);
    });

    // Killer switches to a brand new Room B via room:create on the same socket
    rateLimitNow += 2_000;
    const createB = await emitAck<RoomSessionData>(killerEntry.socket, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'HostB',
    });
    expect(createB.ok).toBe(true);
    await delay(25);

    // Prior player in Room A must be marked offline immediately
    expect(roomA.players[killerEntry.session.playerId]?.isConnected).toBe(false);
    expect(peerA.lastSnapshot?.players.find((p) => p.id === killerEntry.session.playerId)?.isConnected).toBe(false);

    // Even if a killer:grid_update is emitted in Room A, switching socket must NOT receive it
    leakedGrids.length = 0;
    gateway.io.to(`room:${roomCodeA}:killers`).emit(SERVER_EVENTS.KILLER_GRID_UPDATE, {
      nightNumber: 1,
      selections: { x: { targetId: villagerEntry.session.playerId, signal: 'POLICE_Q' } },
      isLocked: false,
      lockedTargetId: null,
    });
    await delay(25);
    expect(leakedGrids).toHaveLength(0);

    // If Host A switches into Room B via room:join, Room A triggers Host disconnect auto-pause
    if (hostA.session.playerId !== killerEntry.session.playerId) {
      rateLimitNow += 2_000;
      const joinB = await emitAck<RoomSessionData>(hostA.socket, CLIENT_EVENTS.ROOM_JOIN, {
        roomCode: createB.ok ? createB.data!.roomCode : '',
        displayName: 'GuestB',
      });
      expect(joinB.ok).toBe(true);
      expect(roomA.players[hostA.session.playerId]?.isConnected).toBe(false);
      await delay(140);
      expect(roomA.isPaused).toBe(true);
      expect(roomA.pausedByHostDisconnect).toBe(true);
    } else {
      await delay(140);
      expect(roomA.isPaused).toBe(true);
      expect(roomA.pausedByHostDisconnect).toBe(true);
    }
  });

  it('covers doctor confirm, vote confirm, host discussion/restart/end/play_again, eviction, non-fn ack, timer callback error safety, and CORS', async () => {
    const players = await createAndJoin(4);
    const host = players[0]!;
    const roomCode = host.session.roomCode;

    // Non-function ack does not crash server
    host.socket.emit(CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      killerCount: 1,
      doctorCount: 1,
      policeCount: 0,
      wakeBufferSec: 3,
      nightActionSec: 15,
    });
    await delay(25);

    for (const socket of players.slice(1).map((p) => p.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    const startRes = await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    expect(startRes.ok).toBe(true);
    await delay(25);
    const room = store.get(roomCode)!;
    const doctorEntry = players.find((p) => p.lastSnapshot?.me.role === 'DOCTOR')!;
    const nonDoctorEntry = players.find((p) => p.session.playerId !== doctorEntry.session.playerId)!;

    // Advance through NIGHT_SLEEP to DOCTOR_PHASE
    rateLimitNow += 2_000;
    for (const p of players) await emitAck(p.socket, CLIENT_EVENTS.ROLE_ACK, {});
    await emitAck(host.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    rateLimitNow += 2_000;
    await emitAck(host.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('NIGHT_SLEEP');
    rateLimitNow += 2_000;
    await emitAck(host.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('DOCTOR_PHASE');

    const docRes = await emitAck(doctorEntry.socket, CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, {
      targetId: doctorEntry.session.playerId,
    });
    expect(docRes.ok).toBe(true);

    // Advance through NIGHT_SLEEP to POLICE_PHASE -> NIGHT_SLEEP -> DAY_ANNOUNCEMENT -> DISCUSSION
    rateLimitNow += 2_000;
    await emitAck(host.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    rateLimitNow += 2_000;
    await emitAck(host.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('POLICE_PHASE');
    rateLimitNow += 2_000;
    await emitAck(host.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('NIGHT_SLEEP');
    rateLimitNow += 2_000;
    await emitAck(host.socket, CLIENT_EVENTS.HOST_PAUSE, {});
    await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('DAY_ANNOUNCEMENT');
    rateLimitNow += 2_000;
    await emitAck(host.socket, CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
    expect(room.phase).toBe('DISCUSSION');

    // End discussion early -> VOTING -> SKIP vote
    const endDisc = await emitAck(host.socket, CLIENT_EVENTS.HOST_END_DISCUSSION, {});
    expect(endDisc.ok).toBe(true);
    expect(room.phase).toBe('VOTING');

    const voteRes = await emitAck(nonDoctorEntry.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, {
      targetId: 'SKIP',
    });
    expect(voteRes.ok).toBe(true);

    // Host end game -> GAME_OVER -> play again -> LOBBY
    const endRes = await emitAck(host.socket, CLIENT_EVENTS.HOST_END_GAME, {});
    expect(endRes.ok).toBe(true);
    expect(room.phase).toBe('GAME_OVER');

    const playAgainRes = await emitAck(host.socket, CLIENT_EVENTS.ROOM_PLAY_AGAIN, {});
    expect(playAgainRes.ok).toBe(true);
    expect(room.phase).toBe('LOBBY');

    // Restart to lobby from active game
    rateLimitNow += 2_000;
    for (const socket of players.slice(1).map((p) => p.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    const restartRes = await emitAck(host.socket, CLIENT_EVENTS.HOST_RESTART_LOBBY, {});
    expect(restartRes.ok).toBe(true);
    expect(room.phase).toBe('LOBBY');

    // Eviction notifies connected socket with ROOM_NOT_FOUND
    const evictErr = waitForEvent<{ code: ErrorCode; message: string }>(
      host.socket,
      SERVER_EVENTS.ERROR_ACTION,
    );
    gateway.handleRoomEvicted(room, [host.socket.id!]);
    expect((await evictErr).code).toBe('ROOM_NOT_FOUND');

    // Real timer-driven advancePhaseOnTimeout + CORS + try/catch error safety
    const loggedErrors: string[] = [];
    const customStore = new InMemoryRoomStore();
    let capturedOnExpire: (() => void) | null = null;
    const customScheduler = new TimerScheduler({
      getRoom: (code) => customStore.get(code),
      setTimeoutFn: (fn) => {
        capturedOnExpire = fn;
        return 1 as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimeoutFn: () => {
        capturedOnExpire = null;
      },
    });
    const customManager = new SessionManager(customStore);
    const corsServer = http.createServer();
    const corsGateway = attachSocketGateway(corsServer, {
      config: loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        CORS_ORIGIN: 'http://localhost:5173',
      }),
      roomStore: customStore,
      sessionManager: customManager,
      timerScheduler: customScheduler,
      audioCueDispatcher: new AudioCueDispatcher(),
      rateLimiter: new RateLimiter(),
      logger: {
        warn: () => {},
        error: (_obj, msg) => loggedErrors.push(msg ?? ''),
      },
    });
    await new Promise<void>((resolve) => corsServer.listen(0, '127.0.0.1', () => resolve()));
    const cAddr = corsServer.address() as AddressInfo;
    const cHost = ioClient(`http://127.0.0.1:${cAddr.port}`, {
      transports: ['websocket'],
      reconnection: false,
    });
    clients.push(cHost);
    await new Promise<void>((resolve) => cHost.once('connect', () => resolve()));

    const createdC = await emitAck<RoomSessionData>(cHost, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'HostC',
    });
    expect(createdC.ok).toBe(true);
    const roomC = customStore.get(createdC.ok ? createdC.data!.roomCode : '')!;
    const extras: ClientSocket[] = [];
    for (let i = 2; i <= 4; i++) {
      const s = ioClient(`http://127.0.0.1:${cAddr.port}`, {
        transports: ['websocket'],
        reconnection: false,
      });
      clients.push(s);
      extras.push(s);
      await new Promise<void>((resolve) => s.once('connect', () => resolve()));
      await emitAck(s, CLIENT_EVENTS.ROOM_JOIN, {
        roomCode: roomC.roomCode,
        displayName: `Extra${i}`,
      });
    }
    for (const socket of extras) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    await emitAck(cHost, CLIENT_EVENTS.ROOM_START, {});
    await emitAck(cHost, CLIENT_EVENTS.ROLE_ACK, {});
    for (const s of extras) await emitAck(s, CLIENT_EVENTS.ROLE_ACK, {});
    expect(roomC.phase).toBe('NIGHT_START');
    expect(capturedOnExpire).not.toBeNull();

    // First verify normal timer-driven advancePhaseOnTimeout transitions to KILLER_PHASE
    const expireToKiller = capturedOnExpire!;
    expireToKiller();
    expect(roomC.phase).toBe('KILLER_PHASE');
    expect(capturedOnExpire).not.toBeNull();

    // Now simulate an exception during the next timer callback and verify try/catch logs safely
    const origSave = customStore.save.bind(customStore);
    customStore.save = () => {
      throw new Error('simulated save failure');
    };
    try {
      const expireWithError = capturedOnExpire!;
      expect(() => expireWithError()).not.toThrow();
      expect(loggedErrors).toContain('Unhandled timer expiration error');
    } finally {
      customStore.save = origSave;
    }

    await corsGateway.close();
    customScheduler.clearAll();
    await new Promise<void>((resolve) => corsServer.close(() => resolve()));
  });

  it('handles room:leave by transferring host in non-empty lobbies and deleting empty rooms', async () => {
    // 1) Solo host leaves -> room deleted and socket detached
    const soloHost = await connectClient();
    const soloCreate = await emitAck<RoomSessionData>(soloHost, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'Solo',
    });
    expect(soloCreate.ok).toBe(true);
    if (!soloCreate.ok || !soloCreate.data) throw new Error('room:create failed');
    const soloCode = soloCreate.data.roomCode;
    expect(store.get(soloCode)).toBeDefined();

    const soloLeave = await emitAck(soloHost, CLIENT_EVENTS.ROOM_LEAVE, {});
    expect(soloLeave.ok).toBe(true);
    expect(store.get(soloCode)).toBeUndefined();
    expect(sessionManager.getContextBySocket(soloHost.id!)).toBeUndefined();

    // 2) Host leaves with another player in lobby -> promotes remaining player
    const [host, p2] = await createAndJoin(2);
    const roomCode = host!.session.roomCode;
    const hostLeave = await emitAck(host!.socket, CLIENT_EVENTS.ROOM_LEAVE, {});
    expect(hostLeave.ok).toBe(true);
    await delay(25);

    const room = store.get(roomCode);
    expect(room).toBeDefined();
    expect(room!.playerOrder).toEqual([p2!.session.playerId]);
    expect(room!.players[p2!.session.playerId]?.isHost).toBe(true);
    expect(p2!.lastSnapshot?.me.isHost).toBe(true);
    expect(sessionManager.getContextBySocket(host!.socket.id!)).toBeUndefined();
  });
});
