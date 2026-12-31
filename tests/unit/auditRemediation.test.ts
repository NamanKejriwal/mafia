import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  DEFAULT_EMPTY_ROOM_TTL_MS,
  DEFAULT_MAX_CONNECTIONS,
  DEFAULT_MAX_ROOMS,
  KILLER_POST_CONFIRM_MS,
  SERVER_EVENTS,
  SOCKET_PING_INTERVAL_MS,
  SOCKET_PING_TIMEOUT_MS,
  type AckResponse,
  type ClientGameSnapshot,
  type KillerGridDTO,
  type RoomSessionData,
} from '@mafia/shared';
import { buildServer, type BuiltServer } from '../../packages/server/src/app.js';
import { loadConfig } from '../../packages/server/src/config.js';
import {
  kickPlayer,
  killerSelect,
  pauseGame,
  resumeGame,
  setNightPhaseOrderOverrideForTesting,
  startGame,
  ackRole,
  advancePhaseOnTimeout,
} from '../../packages/server/src/engine/gameEngine.js';
import { projectKillerGrid } from '../../packages/server/src/projection/stateProjector.js';
import { SessionManager } from '../../packages/server/src/services/sessionManager.js';
import { InMemoryRoomStore } from '../../packages/server/src/store/inMemoryRoomStore.js';
import { RateLimiter } from '../../packages/server/src/socket/rateLimiter.js';
import { ClockSync } from '../../packages/client/src/net/clockSync.js';

function emitAck<T = undefined>(
  socket: ClientSocket,
  event: string,
  payload: unknown = {},
  timeoutMs = 2_000,
): Promise<AckResponse<T>> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout waiting for ack of ${event}`)), timeoutMs);
    socket.emit(event, payload, (res: AckResponse<T>) => {
      clearTimeout(t);
      resolve(res);
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Audit Remediation Regression Tests (P0 / P1 / P2)', () => {
  const servers: BuiltServer[] = [];
  const sockets: ClientSocket[] = [];

  afterEach(async () => {
    setNightPhaseOrderOverrideForTesting(null);
    for (const s of sockets) {
      if (s.connected) s.disconnect();
      s.removeAllListeners();
    }
    sockets.length = 0;
    for (const srv of servers) {
      await srv.close();
    }
    servers.length = 0;
  });

  async function startTestServer(overrides: Record<string, string> = {}) {
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      ...overrides,
    });
    const server = await buildServer({ config, clientDistDir: '/nonexistent-client-dist' });
    servers.push(server);
    await server.app.listen({ host: '127.0.0.1', port: 0 });
    const addr = server.app.server.address() as AddressInfo;
    return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
  }

  async function connectSocket(baseUrl: string): Promise<ClientSocket> {
    const sock = ioClient(baseUrl, {
      transports: ['websocket'],
      autoConnect: true,
      reconnection: false,
    });
    sockets.push(sock);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('connect timeout')), 2_000);
      sock.once('connect', () => {
        clearTimeout(t);
        resolve();
      });
      sock.once('connect_error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
    return sock;
  }

  it('P0.1: kickPlayer during paused KILLER_PHASE populates killerConfirmedIds, sets pausedInternalRemainingMs, and schedules post-confirm timer on resume', () => {
    setNightPhaseOrderOverrideForTesting(['KILLER_PHASE']);
    const store = new InMemoryRoomStore(() => 1_000);
    const sessions = new SessionManager(store, () => 1_000);

    const created = sessions.createRoom('Host', 's1');
    const room = created.room;
    const code = room.roomCode;
    for (let i = 2; i <= 6; i++) {
      sessions.joinRoom(code, `P${i}`, `s${i}`);
    }
    room.config.killerCount = 2;
    room.config.doctorCount = 0;
    room.config.policeCount = 0;

    const startRes = startGame(room, created.player.id, 1_000);
    expect(startRes.ok).toBe(true);
    for (const id of room.playerOrder) {
      ackRole(room, id, 1_100);
    }
    advancePhaseOnTimeout(room, room.phaseVersion, 2_000);
    expect(room.phase).toBe('KILLER_PHASE');

    const killers = room.playerOrder.filter((id) => room.players[id]!.role === 'KILLER');
    const villager = room.playerOrder.find((id) => room.players[id]!.role === 'VILLAGER')!;
    const [k1, k2] = killers as [string, string];

    const sel = killerSelect(room, k1, { targetId: villager, submit: true }, 3_000);
    expect(sel.ok).toBe(true);
    expect(room.night!.killerLockedTargetId).toBeNull();

    const paused = pauseGame(room, created.player.id, 3_500);
    expect(paused.ok).toBe(true);

    const kicked = kickPlayer(room, created.player.id, k2, 4_000);
    expect(kicked.ok).toBe(true);
    expect(room.night!.killerLockedTargetId).toBe(villager);
    expect(room.night!.killerConfirmedIds).toEqual([k1]);
    expect(room.pausedInternalRemainingMs).toBe(KILLER_POST_CONFIRM_MS);

    const grid: KillerGridDTO = projectKillerGrid(room);
    expect(grid.isLocked).toBe(true);
    expect(grid.allConfirmed).toBe(true);
    expect(grid.confirmedIds).toEqual([k1]);

    const resumed = resumeGame(room, created.player.id, 5_000);
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) throw new Error('resumeGame failed');
    expect(resumed.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: KILLER_POST_CONFIRM_MS,
    });
  });

  it('P0.2: enforces MAX_ROOMS limit and returns 503 on GET /ready when at capacity', async () => {
    const { server, baseUrl } = await startTestServer({ MAX_ROOMS: '1' });
    const c1 = await connectSocket(baseUrl);
    const r1 = await emitAck<RoomSessionData>(c1, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Host1' });
    expect(r1.ok).toBe(true);

    const readyAtCap = await server.app.inject({ method: 'GET', url: '/ready' });
    expect(readyAtCap.statusCode).toBe(503);
    expect(readyAtCap.json()).toMatchObject({ status: 'not_ready', reason: 'max_rooms_reached' });

    const c2 = await connectSocket(baseUrl);
    const r2 = await emitAck<RoomSessionData>(c2, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Host2' });
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.code).toBe('ROOM_FULL');
    }
  });

  it('P0.2: enforces MAX_CONNECTIONS limit in Socket.IO middleware', async () => {
    const { baseUrl } = await startTestServer({ MAX_CONNECTIONS: '1' });
    await connectSocket(baseUrl);

    const rejected = ioClient(baseUrl, {
      transports: ['websocket'],
      autoConnect: true,
      reconnection: false,
    });
    sockets.push(rejected);

    const err = await new Promise<Error>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Expected connect_error')), 2_000);
      rejected.once('connect', () => {
        clearTimeout(t);
        reject(new Error('Expected second connection to be rejected'));
      });
      rejected.once('connect_error', (e) => {
        clearTimeout(t);
        resolve(e);
      });
    });
    expect(err.message).toBe('SERVER_BUSY');
  });

  it('P0.3: blocks rate-limit bypass via reconnect by keying authenticated buckets on playerId', async () => {
    const { baseUrl } = await startTestServer();
    const s1 = await connectSocket(baseUrl);
    const created = await emitAck<RoomSessionData>(s1, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Spammer' });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.data) throw new Error('create failed');
    const session = created.data;

    const results = await Promise.all(
      Array.from({ length: 6 }, () => emitAck(s1, CLIENT_EVENTS.CLIENT_PRESENCE, { away: false })),
    );
    expect(results.some((r) => !r.ok && r.code === 'RATE_LIMITED')).toBe(true);

    // Reconnect on a brand-new socket.id — player bucket must still be throttled
    const s2 = await connectSocket(baseUrl);
    const recon = await emitAck(s2, CLIENT_EVENTS.ROOM_RECONNECT, session);
    expect(recon.ok).toBe(true);

    const afterRecon = await emitAck(s2, CLIENT_EVENTS.CLIENT_PRESENCE, { away: false });
    expect(afterRecon.ok).toBe(false);
    if (!afterRecon.ok) {
      expect(afterRecon.code).toBe('RATE_LIMITED');
    }
  });

  it('P0.3: RateLimiter cleanupByPrefix and pruneStale remove matching/expired buckets', () => {
    let now = 1_000;
    const limiter = new RateLimiter(() => now);
    expect(limiter.consume('player:ABCDE:1', 'default')).toBe(true);
    expect(limiter.consume('player:ABCDE:2', 'default')).toBe(true);
    expect(limiter.consume('player:ZZZZZ:1', 'default')).toBe(true);
    expect(limiter.size()).toBe(3);

    limiter.cleanupByPrefix('player:ABCDE:');
    expect(limiter.size()).toBe(1);

    now += 120_000;
    expect(limiter.pruneStale(60_000)).toBe(1);
    expect(limiter.size()).toBe(0);
  });

  it('P0.4: janitor evicts empty LOBBY rooms using emptyRoomTtlMs while preserving active rooms', async () => {
    const { server, baseUrl } = await startTestServer({
      ROOM_TTL_MS: '60000',
      EMPTY_ROOM_TTL_MS: '80',
      JANITOR_INTERVAL_MS: '40',
    });
    const host = await connectSocket(baseUrl);
    const created = await emitAck<RoomSessionData>(host, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Leaver' });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.data) throw new Error('create failed');
    const roomCode = created.data.roomCode;

    host.disconnect();
    await delay(220);
    expect(server.roomStore.get(roomCode)).toBeUndefined();
  });

  it('P1.6: ClockSync.recordSnapshotTime compensates for one-way latency using last RTT sample', () => {
    const sync = new ClockSync();
    // Client clock = 1000..1200 (RTT = 200ms, midpoint = 1100), serverTime = 1100 -> offset = 0
    sync.recordRttSample(1_000, 1_200, 1_100);
    expect(sync.getOffsetMs()).toBe(0);

    // Snapshot generated at serverTime = 2000 arrives 100ms (RTT/2) later at localNow = 2100.
    // Without RTT/2 compensation, offset would drift toward -20ms; with it, offset remains 0.
    const offset = sync.recordSnapshotTime(2_000, 2_100);
    expect(offset).toBe(0);
  });

  it('P1.7 & P2.11: exposes configurable heartbeat/capacity env vars and enriched /health + /ready', async () => {
    const cfg = loadConfig({
      SOCKET_PING_INTERVAL_MS: '12000',
      SOCKET_PING_TIMEOUT_MS: '20000',
    });
    expect(cfg.socketPingIntervalMs).toBe(12_000);
    expect(cfg.socketPingTimeoutMs).toBe(20_000);

    const defaults = loadConfig({});
    expect(defaults.maxRooms).toBe(DEFAULT_MAX_ROOMS);
    expect(defaults.maxConnections).toBe(DEFAULT_MAX_CONNECTIONS);
    expect(defaults.emptyRoomTtlMs).toBe(DEFAULT_EMPTY_ROOM_TTL_MS);
    expect(defaults.socketPingIntervalMs).toBe(SOCKET_PING_INTERVAL_MS);
    expect(defaults.socketPingTimeoutMs).toBe(SOCKET_PING_TIMEOUT_MS);

    const { server, baseUrl } = await startTestServer();
    await connectSocket(baseUrl);
    const healthRes = await server.app.inject({ method: 'GET', url: '/health' });
    expect(healthRes.statusCode).toBe(200);
    const health = healthRes.json();
    expect(health).toMatchObject({
      status: 'ok',
      activeRooms: 0,
      activeConnections: 1,
      maxRooms: DEFAULT_MAX_ROOMS,
      maxConnections: DEFAULT_MAX_CONNECTIONS,
    });
    expect(typeof health.memoryRssMB).toBe('number');
    expect(typeof health.heapUsedMB).toBe('number');

    const readyRes = await server.app.inject({ method: 'GET', url: '/ready' });
    expect(readyRes.statusCode).toBe(200);
    expect(readyRes.json()).toEqual({ status: 'ready', activeRooms: 0, activeConnections: 1 });

    // Confirm disconnect snapshot coalescing works end-to-end
    const cHost = await connectSocket(baseUrl);
    const snaps: ClientGameSnapshot[] = [];
    cHost.on(SERVER_EVENTS.STATE_SNAPSHOT, (s: ClientGameSnapshot) => snaps.push(s));
    const roomRes = await emitAck<RoomSessionData>(cHost, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Host' });
    expect(roomRes.ok).toBe(true);
    if (!roomRes.ok || !roomRes.data) throw new Error('room:create failed');
    const code = roomRes.data.roomCode;
    const guests = await Promise.all(Array.from({ length: 5 }, () => connectSocket(baseUrl)));
    await Promise.all(
      guests.map((g, i) => emitAck(g, CLIENT_EVENTS.ROOM_JOIN, { roomCode: code, displayName: `G${i}` })),
    );
    await delay(100);
    snaps.length = 0;
    for (const g of guests) g.disconnect();
    await delay(120);
    expect(snaps.length).toBeLessThanOrEqual(2);
    expect(snaps.length).toBeGreaterThanOrEqual(1);
  });

  it('Fix 1.1: TRUST_PROXY=false ignores spoofed X-Forwarded-For headers', async () => {
    const defaults = loadConfig({});
    expect(defaults.trustProxy).toBe(false);

    const { baseUrl } = await startTestServer({ TRUST_PROXY: 'false' });
    // Send 51 room:create attempts with unique spoofed X-Forwarded-For headers from the same socket IP.
    // Because trustProxy is false, all share ip:127.0.0.1 (capacity 50 / 10s) and the 51st must be RATE_LIMITED.
    const clients = await Promise.all(
      Array.from({ length: 51 }, (_, i) => {
        const sock = ioClient(baseUrl, {
          transports: ['websocket'],
          autoConnect: true,
          reconnection: false,
          extraHeaders: { 'x-forwarded-for': `203.0.113.${i + 1}` },
        });
        sockets.push(sock);
        return new Promise<ClientSocket>((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('connect timeout')), 3_000);
          sock.once('connect', () => { clearTimeout(t); resolve(sock); });
          sock.once('connect_error', (e) => { clearTimeout(t); reject(e); });
        });
      }),
    );

    const acks = await Promise.all(
      clients.map((s) => emitAck(s, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Spoof' })),
    );
    expect(acks.some((a) => !a.ok && a.code === 'RATE_LIMITED')).toBe(true);
  });

  it('Fix 1.2: TRUST_PROXY=true uses rightmost X-Forwarded-For entry to defeat leftmost spoofing', async () => {
    const { server, baseUrl } = await startTestServer({ TRUST_PROXY: 'true', MAX_ROOMS: '200' });
    const connectWithXff = (xff: string) => {
      const sock = ioClient(baseUrl, {
        transports: ['websocket'],
        autoConnect: true,
        reconnection: false,
        extraHeaders: { 'x-forwarded-for': xff },
      });
      sockets.push(sock);
      return new Promise<ClientSocket>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('connect timeout')), 3_000);
        sock.once('connect', () => { clearTimeout(t); resolve(sock); });
        sock.once('connect_error', (e) => { clearTimeout(t); reject(e); });
      });
    };

    // Exhaust ip_entry bucket for real client IP 198.51.100.10 by varying the spoofed leftmost IP
    const sameRightmost = await Promise.all(
      Array.from({ length: 51 }, (_, i) => connectWithXff(`10.0.0.${i}, 198.51.100.10`)),
    );
    const sameAcks = await Promise.all(
      sameRightmost.map((s) => emitAck(s, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'SpoofL' })),
    );
    expect(sameAcks.some((a) => !a.ok && a.code === 'RATE_LIMITED')).toBe(true);

    // Distinct rightmost IP (198.51.100.99) gets its own fresh bucket and succeeds
    const otherIp = await connectWithXff('10.0.0.1, 198.51.100.99');
    const otherAck = await emitAck(otherIp, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Legit' });
    expect(otherAck.ok).toBe(true);
    expect(server.roomStore.count()).toBeGreaterThanOrEqual(51);
  });

  it('Fix 1.3: RateLimiter.pruneStale runs periodically on the janitor interval', async () => {
    const { server } = await startTestServer({ JANITOR_INTERVAL_MS: '40' });
    const spy = vi.spyOn(server.rateLimiter, 'pruneStale');
    await delay(140);
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
    spy.mockRestore();
  });

  it('Fix 1.4: reconnect:${playerId} buckets are cleaned up on ROOM_LEAVE delete and janitor eviction', async () => {
    // Case A: ROOM_LEAVE deletes room and clears reconnect bucket
    const { server, baseUrl } = await startTestServer();
    const host = await connectSocket(baseUrl);
    const created = await emitAck<RoomSessionData>(host, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Host' });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.data) throw new Error('create failed');
    const session = created.data;

    // Seed reconnect bucket by performing a reconnect
    const host2 = await connectSocket(baseUrl);
    const recon = await emitAck(host2, CLIENT_EVENTS.ROOM_RECONNECT, session);
    expect(recon.ok).toBe(true);
    expect(server.rateLimiter.consume(`reconnect:${session.playerId}`, 'default')).toBe(true);

    // Leave room -> room deleted & reconnect bucket cleaned up
    const leaveRes = await emitAck(host2, CLIENT_EVENTS.ROOM_LEAVE, {});
    expect(leaveRes.ok).toBe(true);
    expect(server.roomStore.get(session.roomCode)).toBeUndefined();
    // After cleanup, consuming 5 tokens must all succeed (fresh bucket)
    const freshCount = [1, 2, 3, 4, 5].filter(() =>
      server.rateLimiter.consume(`reconnect:${session.playerId}`, 'default'),
    ).length;
    expect(freshCount).toBe(5);

    // Case B: Janitor eviction clears reconnect bucket
    const ev = await startTestServer({
      ROOM_TTL_MS: '60000',
      EMPTY_ROOM_TTL_MS: '80',
      JANITOR_INTERVAL_MS: '40',
    });
    const eh1 = await connectSocket(ev.baseUrl);
    const evCreated = await emitAck<RoomSessionData>(eh1, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'EvictHost' });
    expect(evCreated.ok).toBe(true);
    if (!evCreated.ok || !evCreated.data) throw new Error('evict create failed');
    const evSess = evCreated.data;

    const eh2 = await connectSocket(ev.baseUrl);
    expect((await emitAck(eh2, CLIENT_EVENTS.ROOM_RECONNECT, evSess)).ok).toBe(true);
    // Drain remaining 4 tokens (1 used by ROOM_RECONNECT) so bucket is exhausted (0 left)
    for (let i = 0; i < 4; i++) {
      expect(ev.server.rateLimiter.consume(`reconnect:${evSess.playerId}`, 'default')).toBe(true);
    }
    expect(ev.server.rateLimiter.consume(`reconnect:${evSess.playerId}`, 'default')).toBe(false);

    eh2.disconnect();
    await delay(220);
    expect(ev.server.roomStore.get(evSess.roomCode)).toBeUndefined();
    // Bucket was deleted on eviction, so next consume starts fresh and succeeds
    expect(ev.server.rateLimiter.consume(`reconnect:${evSess.playerId}`, 'default')).toBe(true);
  });

  it('Fix 2: concurrent STATE_PROGRESS during pending scheduleSnapshotToAll is never lost by excluded player', async () => {
    const { baseUrl } = await startTestServer();
    const host = await connectSocket(baseUrl);
    const created = await emitAck<RoomSessionData>(host, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Host' });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.data) throw new Error('create failed');
    const code = created.data.roomCode;

    const p2 = await connectSocket(baseUrl);
    const p2Joined = await emitAck<RoomSessionData>(p2, CLIENT_EVENTS.ROOM_JOIN, { roomCode: code, displayName: 'P2' });
    expect(p2Joined.ok).toBe(true);
    if (!p2Joined.ok || !p2Joined.data) throw new Error('p2 join failed');
    const p2Id = p2Joined.data.playerId;
    await delay(100);

    // P3 joins (immediate snapshot to P3 + P3 added to snapshotExcludedPlayers for pending 50ms snapshot),
    // and immediately before 50ms fires, P2 toggles lobbyReady=false (STATE_PROGRESS).
    const p3 = await connectSocket(baseUrl);
    let p3LatestReady: boolean | undefined;
    const applyReady = (snap: ClientGameSnapshot) => {
      const target = snap.players.find((p) => p.id === p2Id);
      if (target) p3LatestReady = target.lobbyReady;
    };
    p3.on(SERVER_EVENTS.STATE_SNAPSHOT, applyReady);
    p3.on(SERVER_EVENTS.STATE_PROGRESS, (prog) => {
      if (prog.lobbyReadyById && Object.prototype.hasOwnProperty.call(prog.lobbyReadyById, p2Id)) {
        p3LatestReady = prog.lobbyReadyById[p2Id];
      }
    });

    const p3Join = await emitAck<RoomSessionData>(p3, CLIENT_EVENTS.ROOM_JOIN, { roomCode: code, displayName: 'P3' });
    expect(p3Join.ok).toBe(true);
    // Emit STATE_PROGRESS inside the 50ms snapshot coalescing window
    const readyAck = await emitAck(p2, CLIENT_EVENTS.ROOM_READY, { ready: false });
    expect(readyAck.ok).toBe(true);

    await delay(220);
    expect(p3LatestReady).toBe(false);
  });

  it('Fix P2.11a: GET /ready returns 503 max_connections_reached at MAX_CONNECTIONS', async () => {
    const { server, baseUrl } = await startTestServer({ MAX_CONNECTIONS: '1' });
    await connectSocket(baseUrl);

    const ready = await server.app.inject({ method: 'GET', url: '/ready' });
    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toMatchObject({ status: 'not_ready', reason: 'max_connections_reached' });
  });

  it('Fix P2.11b: GET /ready returns 503 shutting_down during shutdown', async () => {
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const server = await buildServer({ config, clientDistDir: '/nonexistent-client-dist' });
    await server.app.listen({ host: '127.0.0.1', port: 0 });

    const closePromise = server.close();
    const res = await server.app.inject({ method: 'GET', url: '/ready' });
    await closePromise;
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'not_ready', reason: 'shutting_down' });
  });

  it('Low-2: ROOM_KICK immediately cleans up kicked player rate-limit buckets without affecting host', async () => {
    const { server, baseUrl } = await startTestServer();
    const host = await connectSocket(baseUrl);
    const created = await emitAck<RoomSessionData>(host, CLIENT_EVENTS.ROOM_CREATE, { displayName: 'Host' });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.data) throw new Error('create failed');
    const hostSess = created.data;

    const guest = await connectSocket(baseUrl);
    const joined = await emitAck<RoomSessionData>(guest, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: hostSess.roomCode,
      displayName: 'Guest',
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok || !joined.data) throw new Error('join failed');
    const guestSess = joined.data;

    // Seed & exhaust guest's player and reconnect buckets, and consume 1 token from host's player bucket
    const guestPlayerKey = `player:${hostSess.roomCode}:${guestSess.playerId}`;
    const guestReconKey = `reconnect:${guestSess.playerId}`;
    const hostPlayerKey = `player:${hostSess.roomCode}:${hostSess.playerId}`;
    for (let i = 0; i < 5; i++) {
      expect(server.rateLimiter.consume(guestPlayerKey, 'default')).toBe(true);
      expect(server.rateLimiter.consume(guestReconKey, 'default')).toBe(true);
    }
    expect(server.rateLimiter.consume(guestPlayerKey, 'default')).toBe(false);
    expect(server.rateLimiter.consume(guestReconKey, 'default')).toBe(false);
    expect(server.rateLimiter.consume(hostPlayerKey, 'default')).toBe(true);

    // Host kicks guest (uses 1 more token from hostPlayerKey -> 2 used, 3 left)
    const kickRes = await emitAck(host, CLIENT_EVENTS.ROOM_KICK, {
      targetPlayerId: guestSess.playerId,
    });
    expect(kickRes.ok).toBe(true);

    // Guest's player and reconnect buckets were immediately deleted (5 fresh tokens available)
    const guestPlayerFresh = [1, 2, 3, 4, 5].filter(() =>
      server.rateLimiter.consume(guestPlayerKey, 'default'),
    ).length;
    const guestReconFresh = [1, 2, 3, 4, 5].filter(() =>
      server.rateLimiter.consume(guestReconKey, 'default'),
    ).length;
    expect(guestPlayerFresh).toBe(5);
    expect(guestReconFresh).toBe(5);

    // Host's bucket was NOT reset (only 3 tokens remain out of 5)
    const hostRemaining = [1, 2, 3, 4, 5].filter(() =>
      server.rateLimiter.consume(hostPlayerKey, 'default'),
    ).length;
    expect(hostRemaining).toBe(3);
  });
});
