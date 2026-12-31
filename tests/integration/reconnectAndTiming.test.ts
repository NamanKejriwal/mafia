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
  type KillerGridDTO,
  type PoliceResultDTO,
  type RoomSessionData,
  type RoomState,
  type StateProgressDTO,
} from '@mafia/shared';
import { buildServer, type BuiltServer } from '../../packages/server/src/app.js';
import { loadConfig } from '../../packages/server/src/config.js';
import { setNightPhaseOrderOverrideForTesting } from '../../packages/server/src/engine/gameEngine.js';
import { applyStateProgress } from '../../packages/client/src/store/useGameStore.js';

interface TestClient {
  socket: ClientSocket;
  session: RoomSessionData;
  snapshots: ClientGameSnapshot[];
  progressEvents: StateProgressDTO[];
  lastSnapshot: ClientGameSnapshot | null;
  audioCues: AudioCueDTO[];
  killerGrids: KillerGridDTO[];
  policeResults: PoliceResultDTO[];
}

interface PendingTimer {
  roomCode: string;
  phaseVersion: number;
  durationMs: number;
  onExpire: (room: RoomState, phaseVersion: number, nowMs: number) => void;
}

interface TimerController {
  pending: Map<string, PendingTimer>;
  history: Array<{ roomCode: string; phaseVersion: number; durationMs: number }>;
  triggerPhaseExpiry(roomCode: string): void;
  clearHistory(): void;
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
  const history: Array<{ roomCode: string; phaseVersion: number; durationMs: number }> = [];
  const origSchedule = server.timerScheduler.schedule.bind(server.timerScheduler);
  const origCancel = server.timerScheduler.cancel.bind(server.timerScheduler);

  server.timerScheduler.schedule = (roomCode, phaseVersion, durationMs, onExpire) => {
    const key = roomCode.toUpperCase();
    // Call origSchedule first because TimerScheduler.schedule() invokes this.cancel(key) internally
    origSchedule(roomCode, phaseVersion, durationMs, onExpire);
    pending.set(key, { roomCode: key, phaseVersion, durationMs, onExpire });
    history.push({ roomCode: key, phaseVersion, durationMs });
  };

  server.timerScheduler.cancel = (roomCode) => {
    pending.delete(roomCode.toUpperCase());
    origCancel(roomCode);
  };

  return {
    pending,
    history,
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
      if (room.isPaused || room.phaseVersion !== entry.phaseVersion) {
        throw new Error(
          `Cannot trigger timer for room ${key}: paused=${room.isPaused}, version=${room.phaseVersion} !== ${entry.phaseVersion}`,
        );
      }
      pending.delete(key);
      origCancel(key);
      entry.onExpire(room, entry.phaseVersion, room.internalPhaseEndsAt ?? room.phaseEndsAt ?? Date.now());
    },
    clearHistory() {
      history.length = 0;
    },
  };
}

function resetRateLimits(server: BuiltServer, clients: readonly TestClient[]): void {
  for (const c of clients) {
    if (c.socket.id) {
      server.rateLimiter.cleanup(c.socket.id);
    }
    if (c.session.roomCode && c.session.playerId) {
      server.rateLimiter.cleanup(`player:${c.session.roomCode}:${c.session.playerId}`);
    }
  }
}

describe('Integration: reconnect, dead-role timing, offline killer, host auto-pause, rate limits & room cap (T5.2)', () => {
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

  async function createTestServer(envOverrides: Record<string, string> = {}): Promise<{
    server: BuiltServer;
    baseUrl: string;
    timers: TimerController;
  }> {
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      ...envOverrides,
    });
    const server = await buildServer({
      config,
      clientDistDir: '/nonexistent-client-dist',
    });
    servers.push(server);
    const timers = attachTimerController(server);
    await server.app.listen({ host: '127.0.0.1', port: 0 });
    const addr = server.app.server.address() as AddressInfo;
    return { server, baseUrl: `http://127.0.0.1:${addr.port}`, timers };
  }

  async function connectTestClient(baseUrl: string): Promise<TestClient> {
    const socket = ioClient(baseUrl, {
      transports: ['websocket'],
      autoConnect: true,
      reconnection: false,
    });
    sockets.push(socket);

    const client: TestClient = {
      socket,
      session: { roomCode: '', playerId: '', sessionToken: '' },
      snapshots: [],
      progressEvents: [],
      lastSnapshot: null,
      audioCues: [],
      killerGrids: [],
      policeResults: [],
    };

    socket.on(SERVER_EVENTS.STATE_SNAPSHOT, (snap: ClientGameSnapshot) => {
      client.snapshots.push(snap);
      client.lastSnapshot = snap;
    });
    socket.on(SERVER_EVENTS.STATE_PROGRESS, (progress: StateProgressDTO) => {
      client.progressEvents.push(progress);
      if (client.lastSnapshot) {
        const merged = applyStateProgress(client.lastSnapshot, progress);
        if (merged) {
          client.lastSnapshot = merged;
        }
      }
    });
    socket.on(SERVER_EVENTS.AUDIO_CUE, (cue: AudioCueDTO) => {
      client.audioCues.push(cue);
    });
    socket.on(SERVER_EVENTS.KILLER_GRID_UPDATE, (grid: KillerGridDTO) => {
      client.killerGrids.push(grid);
    });
    socket.on(SERVER_EVENTS.POLICE_RESULT, (res: PoliceResultDTO) => {
      client.policeResults.push(res);
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 2_000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.once('connect_error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    return client;
  }

  async function createRoomWithPlayers(
    baseUrl: string,
    count: number,
  ): Promise<{ host: TestClient; clients: TestClient[]; roomCode: string }> {
    const host = await connectTestClient(baseUrl);
    const created = await emitAck<RoomSessionData>(host.socket, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'Host',
    });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.data) throw new Error('room:create failed');
    host.session = created.data;
    const roomCode = host.session.roomCode;

    const clients: TestClient[] = [host];
    for (let i = 2; i <= count; i++) {
      const c = await connectTestClient(baseUrl);
      const joined = await emitAck<RoomSessionData>(c.socket, CLIENT_EVENTS.ROOM_JOIN, {
        roomCode,
        displayName: `Player${i}`,
      });
      expect(joined.ok).toBe(true);
      if (!joined.ok || !joined.data) throw new Error(`room:join Player${i} failed`);
      c.session = joined.data;
      clients.push(c);
    }

    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.players.length === count, `${count} players joined`)),
    );
    return { host, clients, roomCode };
  }

  async function startAndAckAll(clients: readonly TestClient[], host: TestClient): Promise<void> {
    for (const socket of clients.filter((c) => c !== host).map((c) => c.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {})).ok).toBe(true);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'ROLE_REVEAL', 'ROLE_REVEAL')),
    );
    for (const c of clients) {
      expect((await emitAck(c.socket, CLIENT_EVENTS.ROLE_ACK, {})).ok).toBe(true);
    }
    await waitForSnapshot(host, (s) => s.phase === 'NIGHT_START', 'NIGHT_START');
  }

  it('SRS-CON-007: never skips DOCTOR_PHASE or POLICE_PHASE when all Doctors and Police are dead and runs randomized decoy timing with nominal projected deadline and zero sleeping-player leaks', async () => {
    const { server, baseUrl, timers } = await createTestServer();
    const { host, clients, roomCode } = await createRoomWithPlayers(baseUrl, 6);

    expect(
      (
        await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
          killerCount: 1,
          doctorCount: 1,
          policeCount: 1,
          wakeBufferSec: 5,
          nightActionSec: 30,
        })
      ).ok,
    ).toBe(true);

    await startAndAckAll(clients, host);
    // The simulated night skips the real delay that refills the host's lobby command budget.
    resetRateLimits(server, clients);

    const k1 = clients.find((c) => c.lastSnapshot!.me.role === 'KILLER')!;
    const doc = clients.find((c) => c.lastSnapshot!.me.role === 'DOCTOR')!;
    const pol = clients.find((c) => c.lastSnapshot!.me.role === 'POLICE')!;
    const villagers = clients.filter((c) => c.lastSnapshot!.me.role === 'VILLAGER');
    const room = server.roomStore.get(roomCode)!;

    // Night 1: kill the Doctor (Doctor saves a Villager instead)
    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(k1, (s) => s.phase === 'KILLER_PHASE', 'N1 KILLER_PHASE');
    for (const sleeper of [doc, pol, ...villagers]) {
      sleeper.snapshots.length = 0;
    }
    expect((await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId: doc.session.playerId, submit: true })).ok).toBe(true);
    expect((await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_CONFIRM, {})).ok).toBe(true);
    await delay(30);
    // PERF-001: Sleeping players received ZERO state:snapshot broadcasts during Killer actions
    for (const sleeper of [doc, pol, ...villagers]) {
      expect(sleeper.snapshots).toHaveLength(0);
    }

    timers.triggerPhaseExpiry(roomCode); // KILLER NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DOCTOR_PHASE
    await waitForSnapshot(doc, (s) => s.phase === 'DOCTOR_PHASE', 'N1 DOCTOR_PHASE');
    for (const sleeper of [k1, pol, ...villagers]) {
      sleeper.snapshots.length = 0;
    }
    expect((await emitAck(doc.socket, CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, { targetId: villagers[0]!.session.playerId })).ok).toBe(true);
    await delay(30);
    for (const sleeper of [k1, pol, ...villagers]) {
      expect(sleeper.snapshots).toHaveLength(0);
    }

    timers.triggerPhaseExpiry(roomCode); // DOCTOR NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // POLICE_PHASE
    await waitForSnapshot(pol, (s) => s.phase === 'POLICE_PHASE', 'N1 POLICE_PHASE');
    for (const sleeper of [k1, doc, ...villagers]) {
      sleeper.snapshots.length = 0;
    }
    expect((await emitAck(pol.socket, CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, { targetId: k1.session.playerId })).ok).toBe(true);
    await delay(30);
    for (const sleeper of [k1, doc, ...villagers]) {
      expect(sleeper.snapshots).toHaveLength(0);
    }

    timers.triggerPhaseExpiry(roomCode); // POLICE NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DAY_ANNOUNCEMENT
    await waitForSnapshot(host, (s) => s.phase === 'DAY_ANNOUNCEMENT', 'Day 1 announcement');
    expect(room.players[doc.session.playerId]!.isAlive).toBe(false);

    // Day 1: eliminate the Police (4 vs 1) -> 1K + 3V remain so game enters Night 2
    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(host, (s) => s.phase === 'DISCUSSION', 'Day 1 discussion');
    resetRateLimits(server, clients);
    expect((await emitAck(host.socket, CLIENT_EVENTS.HOST_END_DISCUSSION, {})).ok).toBe(true);
    await waitForSnapshot(host, (s) => s.phase === 'VOTING', 'Day 1 voting');

    expect((await emitAck(pol.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'SKIP' })).ok).toBe(true);
    for (const voter of [k1, ...villagers]) {
      expect((await emitAck(voter.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: pol.session.playerId })).ok).toBe(true);
    }

    await waitForSnapshot(host, (s) => s.phase === 'VOTE_RESOLUTION', 'Day 1 VOTE_RESOLUTION');
    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(host, (s) => s.phase === 'NIGHT_START' && s.roundNumber === 2, 'Night 2 start');
    expect(room.players[pol.session.playerId]!.isAlive).toBe(false);

    // Wait for Night 2's NIGHT_FALL cue to arrive before clearing buffers so it cannot land after reset
    await waitForCondition(
      () => host.audioCues.some((c) => c.cueId === 'NIGHT_FALL' && c.phaseVersion === room.phaseVersion),
      'Night 2 NIGHT_FALL cue',
    );

    // Night 2: 0 living Doctors, 0 living Police -> verify both phases are NEVER skipped,
    // project full nominal 35s phaseEndsAt to clients, and schedule bounded randomized decoy timers
    for (const c of clients) c.audioCues.length = 0;
    timers.clearHistory();

    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(host, (s) => s.phase === 'KILLER_PHASE' && s.roundNumber === 2, 'N2 KILLER_PHASE');

    timers.triggerPhaseExpiry(roomCode); // KILLER NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DOCTOR_PHASE
    await waitForSnapshot(host, (s) => s.phase === 'DOCTOR_PHASE' && s.roundNumber === 2, 'N2 DOCTOR_PHASE');
    expect(room.phaseEndsAt! - room.phaseStartedAt!).toBe(35_000);
    expect(room.wakeBufferEndsAt! - room.phaseStartedAt!).toBe(5_000);
    expect(host.lastSnapshot!.phaseEndsAt! - host.lastSnapshot!.phaseStartedAt!).toBe(35_000);
    const docDecoyMs = timers.history.find((h) => h.phaseVersion === room.phaseVersion)?.durationMs ?? 0;
    expect(docDecoyMs).toBeGreaterThanOrEqual(8_000);
    expect(docDecoyMs).toBeLessThanOrEqual(35_000);
    expect(room.internalPhaseEndsAt).toBe(room.phaseStartedAt! + docDecoyMs);

    timers.triggerPhaseExpiry(roomCode); // DOCTOR NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // POLICE_PHASE
    await waitForSnapshot(host, (s) => s.phase === 'POLICE_PHASE' && s.roundNumber === 2, 'N2 POLICE_PHASE');
    expect(room.phaseEndsAt! - room.phaseStartedAt!).toBe(35_000);
    expect(room.wakeBufferEndsAt! - room.phaseStartedAt!).toBe(5_000);
    expect(host.lastSnapshot!.phaseEndsAt! - host.lastSnapshot!.phaseStartedAt!).toBe(35_000);
    const polDecoyMs = timers.history.find((h) => h.phaseVersion === room.phaseVersion)?.durationMs ?? 0;
    expect(polDecoyMs).toBeGreaterThanOrEqual(11_000);
    expect(polDecoyMs).toBeLessThanOrEqual(35_000);
    expect(room.internalPhaseEndsAt).toBe(room.phaseStartedAt! + polDecoyMs);

    timers.triggerPhaseExpiry(roomCode); // POLICE NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DAY_ANNOUNCEMENT
    await waitForSnapshot(host, (s) => s.phase === 'DAY_ANNOUNCEMENT' && s.roundNumber === 2, 'Day 2 announcement');
    await delay(20);

    expect(host.audioCues.map((c) => c.cueId)).toEqual([
      'KILLERS_WAKE',
      'KILLERS_SLEEP',
      'DOCTOR_WAKE',
      'DOCTOR_SLEEP',
      'POLICE_WAKE',
      'POLICE_SLEEP',
      'DAWN_WAKE',
      'NOBODY_DIED',
    ]);
    for (const nonHost of clients.slice(1)) {
      expect(nonHost.audioCues).toHaveLength(0);
    }
  });

  it('SRS-ERR-002 & SRS-NFR-010: recovers Killer grid, Police result, and mid-vote player state on reconnect (rejects wrong token)', async () => {
    const { server, baseUrl, timers } = await createTestServer();
    const { host, clients, roomCode } = await createRoomWithPlayers(baseUrl, 5);

    expect(
      (
        await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
          killerCount: 1,
          doctorCount: 1,
          policeCount: 1,
        })
      ).ok,
    ).toBe(true);
    await startAndAckAll(clients, host);
    // The simulated night skips the real delay that refills the host's lobby command budget.
    resetRateLimits(server, clients);

    const k1 = clients.find((c) => c.lastSnapshot!.me.role === 'KILLER')!;
    const pol = clients.find((c) => c.lastSnapshot!.me.role === 'POLICE')!;
    const v1 = clients.find((c) => c.lastSnapshot!.me.role === 'VILLAGER')!;
    const room = server.roomStore.get(roomCode)!;

    // 1) Killer disconnects mid-KILLER_PHASE and reconnects
    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(k1, (s) => s.phase === 'KILLER_PHASE', 'KILLER_PHASE');
    expect((await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId: v1.session.playerId, submit: true })).ok).toBe(true);
    k1.socket.disconnect();
    await waitForCondition(() => !room.players[k1.session.playerId]!.isConnected, 'k1 disconnected');

    const k1Recon = await connectTestClient(baseUrl);
    const badToken = await emitAck(k1Recon.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: k1.session.playerId,
      sessionToken: 'WrongToken0123456789012345678901',
    });
    expect(badToken).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });

    const k1GridPromise = waitForEvent<KillerGridDTO>(k1Recon.socket, SERVER_EVENTS.KILLER_GRID_UPDATE);
    const k1ReconRes = await emitAck(k1Recon.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: k1.session.playerId,
      sessionToken: k1.session.sessionToken,
    });
    expect(k1ReconRes.ok).toBe(true);
    expect(await k1GridPromise).toMatchObject({
      isLocked: true,
      lockedTargetId: v1.session.playerId,
    });
    await waitForSnapshot(k1Recon, (s) => s.phase === 'KILLER_PHASE', 'k1 snapshot restored');

    // 2) Police submits check, disconnects mid-POLICE_PHASE, reconnects and re-receives private result
    const hostAfterKiller = host === k1 ? k1Recon : host;
    timers.triggerPhaseExpiry(roomCode); // KILLER NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DOCTOR_PHASE
    await waitForSnapshot(hostAfterKiller, (s) => s.phase === 'DOCTOR_PHASE', 'DOCTOR_PHASE');
    // Save v1 so game continues to voting
    const doc = clients.find((c) => c.lastSnapshot!.me.role === 'DOCTOR')!;
    expect((await emitAck(doc.socket, CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, { targetId: v1.session.playerId })).ok).toBe(true);

    timers.triggerPhaseExpiry(roomCode); // DOCTOR NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // POLICE_PHASE
    await waitForSnapshot(pol, (s) => s.phase === 'POLICE_PHASE', 'POLICE_PHASE');
    expect((await emitAck(pol.socket, CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, { targetId: k1.session.playerId })).ok).toBe(true);
    pol.socket.disconnect();
    await waitForCondition(() => !room.players[pol.session.playerId]!.isConnected, 'pol disconnected');

    const polRecon = await connectTestClient(baseUrl);
    const polResPromise = waitForEvent<PoliceResultDTO>(polRecon.socket, SERVER_EVENTS.POLICE_RESULT);
    const polReconRes = await emitAck(polRecon.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: pol.session.playerId,
      sessionToken: pol.session.sessionToken,
    });
    expect(polReconRes.ok).toBe(true);
    expect(await polResPromise).toMatchObject({
      nightNumber: 1,
      targetId: k1.session.playerId,
      isKiller: true,
    });
    const polSnap = await waitForSnapshot(polRecon, (s) => s.phase === 'POLICE_PHASE', 'pol snapshot restored');
    expect(polSnap.me.hasSubmittedCurrentAction).toBe(true);

    // 3) Living player disconnects mid-VOTING, reconnects, recovers state + accurate phaseEndsAt, and casts vote
    timers.triggerPhaseExpiry(roomCode); // POLICE NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DAY_ANNOUNCEMENT
    timers.triggerPhaseExpiry(roomCode); // DISCUSSION
    resetRateLimits(server, clients);
    const hostActive = host === k1 ? k1Recon : host === pol ? polRecon : host;
    expect((await emitAck(hostActive.socket, CLIENT_EVENTS.HOST_END_DISCUSSION, {})).ok).toBe(true);
    await waitForSnapshot(v1, (s) => s.phase === 'VOTING', 'VOTING');
    const voteEndsAt = room.phaseEndsAt!;

    v1.socket.disconnect();
    await waitForCondition(() => !room.players[v1.session.playerId]!.isConnected, 'v1 disconnected');

    const v1Recon = await connectTestClient(baseUrl);
    const v1Bad = await emitAck(v1Recon.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: v1.session.playerId,
      sessionToken: 'BadToken012345678901234567890123',
    });
    expect(v1Bad).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });

    expect(
      (
        await emitAck(v1Recon.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
          roomCode,
          playerId: v1.session.playerId,
          sessionToken: v1.session.sessionToken,
        })
      ).ok,
    ).toBe(true);
    const v1Snap = await waitForSnapshot(v1Recon, (s) => s.phase === 'VOTING', 'v1 voting snapshot');
    expect(v1Snap.me.hasSubmittedCurrentAction).toBe(false);
    expect(v1Snap.phaseEndsAt).toBe(voteEndsAt);

    expect((await emitAck(v1Recon.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'SKIP' })).ok).toBe(true);
    const v1AfterVote = await waitForSnapshot(
      v1Recon,
      (s) => s.voteContext?.submittedCount === 1,
      'v1 vote recorded',
    );
    expect(v1AfterVote.voteContext?.submittedCount).toBe(1);
    expect(room.vote?.votes[v1.session.playerId]).toBe('SKIP');
  });

  it('SRS-ERR-003: supersedes an existing active tab and delivers snapshots to the new tab', async () => {
    const { baseUrl } = await createTestServer();
    const { host, clients, roomCode } = await createRoomWithPlayers(baseUrl, 4);
    const player2TabA = clients[1]!;
    const player2TabB = await connectTestClient(baseUrl);

    const supersededPromise = waitForEvent<{ reason: string }>(
      player2TabA.socket,
      SERVER_EVENTS.SESSION_SUPERSEDED,
    );
    const disconnectedPromise = new Promise<void>((resolve) => {
      player2TabA.socket.once('disconnect', () => resolve());
    });

    const reconRes = await emitAck(player2TabB.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: player2TabA.session.playerId,
      sessionToken: player2TabA.session.sessionToken,
    });
    expect(reconRes.ok).toBe(true);
    expect(await supersededPromise).toEqual({ reason: 'NEW_TAB_CONNECTED' });
    await disconnectedPromise;
    expect(player2TabA.socket.connected).toBe(false);
    expect(player2TabB.socket.connected).toBe(true);

    // Subsequent room update flows to Tab B
    expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, { discussionSec: 150 })).ok).toBe(true);
    const tabBSnap = await waitForSnapshot(
      player2TabB,
      (s) => s.config.discussionSec === 150,
      'Tab B receives updated config snapshot',
    );
    expect(tabBSnap.me.id).toBe(player2TabA.session.playerId);
  });

  it('U-01 / SRS-ERR-004: keeps offline Killer in early-lock denominator and resolves 0:00 tie vs consensus accurately', async () => {
    const { server, baseUrl, timers } = await createTestServer();

    // Room 1: Tap A + disconnect vs Tap B -> tie = no kill at 0:00; Night 2 offline w/ no tap stays unlocked
    const r1 = await createRoomWithPlayers(baseUrl, 6);
    expect(
      (
        await emitAck(r1.host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
          killerCount: 2,
          doctorCount: 0,
          policeCount: 0,
        })
      ).ok,
    ).toBe(true);
    await startAndAckAll(r1.clients, r1.host);

    const killers = r1.clients.filter((c) => c.lastSnapshot!.me.role === 'KILLER');
    // Always disconnect a non-Host Killer so Host remains online and receives dawn announcements
    const k1 = killers.find((c) => c !== r1.host)!;
    const k2 = killers.find((c) => c !== k1)!;
    const villagers = r1.clients.filter((c) => c.lastSnapshot!.me.role === 'VILLAGER');
    const v1 = villagers[0]!;
    const v2 = villagers[1]!;
    const room1 = server.roomStore.get(r1.roomCode)!;

    timers.triggerPhaseExpiry(r1.roomCode);
    await waitForSnapshot(k1, (s) => s.phase === 'KILLER_PHASE', 'R1 N1 KILLER_PHASE');

    expect((await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId: v1.session.playerId, submit: true })).ok).toBe(true);
    k1.socket.disconnect();
    await waitForCondition(() => !room1.players[k1.session.playerId]!.isConnected, 'k1 offline');

    k2.killerGrids.length = 0;
    expect((await emitAck(k2.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId: v2.session.playerId, submit: true })).ok).toBe(true);
    await waitForCondition(() => k2.killerGrids.length >= 1, 'k2 grid after split tap');
    expect(k2.killerGrids[k2.killerGrids.length - 1]).toMatchObject({
      isLocked: false,
      lockedTargetId: null,
    });

    // Advance Night 1 to dawn -> 1v1 tie = NOBODY_DIED
    r1.host.audioCues.length = 0;
    timers.triggerPhaseExpiry(r1.roomCode); // KILLER NIGHT_SLEEP
    timers.triggerPhaseExpiry(r1.roomCode); // DOCTOR_PHASE
    timers.triggerPhaseExpiry(r1.roomCode); // DOCTOR NIGHT_SLEEP
    timers.triggerPhaseExpiry(r1.roomCode); // POLICE_PHASE
    timers.triggerPhaseExpiry(r1.roomCode); // POLICE NIGHT_SLEEP
    timers.triggerPhaseExpiry(r1.roomCode); // DAY_ANNOUNCEMENT
    await waitForSnapshot(r1.host, (s) => s.phase === 'DAY_ANNOUNCEMENT', 'R1 Day 1 announcement');
    await waitForCondition(
      () => r1.host.audioCues.some((c) => c.cueId === 'NOBODY_DIED'),
      'R1 NOBODY_DIED cue',
    );
    expect(r1.clients.every((c) => c.lastSnapshot!.me.isAlive)).toBe(true);

    // Advance to Night 2 -> k1 stays disconnected WITHOUT tapping; k2 tapping v1 MUST NOT early-lock
    timers.triggerPhaseExpiry(r1.roomCode); // DISCUSSION
    resetRateLimits(server, r1.clients);
    expect((await emitAck(r1.host.socket, CLIENT_EVENTS.HOST_END_DISCUSSION, {})).ok).toBe(true);
    await waitForSnapshot(r1.host, (s) => s.phase === 'VOTING', 'R1 Day 1 voting');
    for (const c of r1.clients.filter((x) => x !== k1)) {
      expect((await emitAck(c.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'SKIP' })).ok).toBe(true);
    }
    timers.triggerPhaseExpiry(r1.roomCode); // VOTING timeout (5 SKIPs) -> VOTE_RESOLUTION -> NIGHT_START round 2
    await waitForSnapshot(k2, (s) => s.phase === 'VOTE_RESOLUTION', 'R1 Day 1 VOTE_RESOLUTION');
    timers.triggerPhaseExpiry(r1.roomCode);

    await waitForSnapshot(k2, (s) => s.phase === 'NIGHT_START' && s.roundNumber === 2, 'R1 N2 start');
    timers.triggerPhaseExpiry(r1.roomCode);
    await waitForSnapshot(k2, (s) => s.phase === 'KILLER_PHASE' && s.roundNumber === 2, 'R1 N2 KILLER_PHASE');
    k2.killerGrids.length = 0;
    expect((await emitAck(k2.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId: v1.session.playerId })).ok).toBe(true);
    await waitForCondition(() => k2.killerGrids.length >= 1, 'k2 grid in N2');
    expect(k2.killerGrids[k2.killerGrids.length - 1]?.isLocked).toBe(false);

    // Room 2: Both Killers tap Target A (Killer 1 disconnects after tapping) -> Target A dies at 0:00
    const r2 = await createRoomWithPlayers(baseUrl, 6);
    expect(
      (
        await emitAck(r2.host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
          killerCount: 2,
          doctorCount: 0,
          policeCount: 0,
        })
      ).ok,
    ).toBe(true);
    await startAndAckAll(r2.clients, r2.host);
    const r2Killers = r2.clients.filter((c) => c.lastSnapshot!.me.role === 'KILLER');
    const r2k1 = r2Killers.find((c) => c !== r2.host)!;
    const r2k2 = r2Killers.find((c) => c !== r2k1)!;
    const targetA = r2.clients.find((c) => c.lastSnapshot!.me.role === 'VILLAGER')!;
    const room2 = server.roomStore.get(r2.roomCode)!;

    timers.triggerPhaseExpiry(r2.roomCode);
    await waitForSnapshot(r2k1, (s) => s.phase === 'KILLER_PHASE', 'R2 N1 KILLER_PHASE');

    expect((await emitAck(r2k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId: targetA.session.playerId })).ok).toBe(true);
    r2k1.socket.disconnect();
    await waitForCondition(() => !room2.players[r2k1.session.playerId]!.isConnected, 'r2k1 offline');

    expect((await emitAck(r2k2.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId: targetA.session.playerId, submit: true })).ok).toBe(true);
    timers.triggerPhaseExpiry(r2.roomCode); // KILLER NIGHT_SLEEP
    timers.triggerPhaseExpiry(r2.roomCode); // DOCTOR_PHASE
    timers.triggerPhaseExpiry(r2.roomCode); // DOCTOR NIGHT_SLEEP
    timers.triggerPhaseExpiry(r2.roomCode); // POLICE_PHASE
    timers.triggerPhaseExpiry(r2.roomCode); // POLICE NIGHT_SLEEP
    timers.triggerPhaseExpiry(r2.roomCode); // DAY_ANNOUNCEMENT

    await waitForSnapshot(targetA, (s) => s.phase === 'DAY_ANNOUNCEMENT', 'R2 Day 1 announcement');
    expect(room2.players[targetA.session.playerId]!.isAlive).toBe(false);
  });

  it('U-03 / SRS-ERR-007 & SRS-ERR-008: cancels Host auto-pause within grace window and auto-pauses + resumes past grace window', async () => {
    const { server, baseUrl, timers } = await createTestServer({
      HOST_DISCONNECT_PAUSE_MS: '150',
    });
    const { host, clients, roomCode } = await createRoomWithPlayers(baseUrl, 4);
    const nonHosts = clients.slice(1);
    const room = server.roomStore.get(roomCode)!;

    await startAndAckAll(clients, host);
    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(host, (s) => s.phase === 'KILLER_PHASE', 'KILLER_PHASE');

    // 1) Reconnect within grace window (< 80ms) -> auto-pause cancelled, zero replayed cues
    host.socket.disconnect();
    await delay(30);

    const hostTab2 = await connectTestClient(baseUrl);
    const recon1 = await emitAck(hostTab2.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: host.session.playerId,
      sessionToken: host.session.sessionToken,
    });
    expect(recon1.ok).toBe(true);
    const hostTab2Snap = await waitForSnapshot(hostTab2, (s) => s.phase === 'KILLER_PHASE', 'hostTab2 snapshot');
    expect(hostTab2Snap.me.isHost).toBe(true);

    await delay(220);
    expect(room.isPaused).toBe(false);
    expect(room.pausedByHostDisconnect).toBe(false);
    expect(hostTab2.audioCues).toHaveLength(0);

    // 2) Disconnect past grace window (> 150ms) -> auto-pause broadcast to all remaining players
    const phaseEndsAtBefore = room.phaseEndsAt!;
    hostTab2.socket.disconnect();

    await Promise.all(
      nonHosts.map((c) =>
        waitForSnapshot(
          c,
          (s) => s.isPaused === true && s.pausedByHostDisconnect === true,
          'auto-paused snapshot',
        ),
      ),
    );
    expect(server.timerScheduler.hasPhaseTimer(roomCode)).toBe(false);
    await delay(80);

    // Reconnect Host & manually resume -> shifted phaseEndsAt & active timer restored
    const hostTab3 = await connectTestClient(baseUrl);
    const recon2 = await emitAck(hostTab3.socket, CLIENT_EVENTS.ROOM_RECONNECT, {
      roomCode,
      playerId: host.session.playerId,
      sessionToken: host.session.sessionToken,
    });
    expect(recon2.ok).toBe(true);
    expect(room.isPaused).toBe(true);
    expect(hostTab3.audioCues).toHaveLength(0);

    const resumeRes = await emitAck(hostTab3.socket, CLIENT_EVENTS.HOST_RESUME, {});
    expect(resumeRes.ok).toBe(true);
    expect(room.isPaused).toBe(false);
    expect(room.pausedByHostDisconnect).toBe(false);
    expect(server.timerScheduler.hasPhaseTimer(roomCode)).toBe(true);
    expect(room.phaseEndsAt!).toBeGreaterThan(phaseEndsAtBefore);
  });

  it('SRS-ERR-017 & U-05: enforces killer_select (10/2s) and default (5/2s) rate limits and caps rooms at 20 players', async () => {
    const { server, baseUrl, timers } = await createTestServer();

    // 6A: Burst > 10 night:killer_select events inside 2s (NO rate-limit reset!)
    const { host, clients, roomCode } = await createRoomWithPlayers(baseUrl, 5);
    expect(
      (
        await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
          killerCount: 2,
          doctorCount: 0,
          policeCount: 0,
        })
      ).ok,
    ).toBe(true);
    await startAndAckAll(clients, host);
    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(host, (s) => s.phase === 'KILLER_PHASE', 'KILLER_PHASE');

    const k1 = clients.find((c) => c.lastSnapshot!.me.role === 'KILLER')!;
    const villagers = clients.filter((c) => c.lastSnapshot!.me.role === 'VILLAGER');
    const v1 = villagers[0]!;
    const v2 = villagers[1]!;

    let lastValidTarget = '';
    const killerAcks: AckResponse[] = [];
    for (let i = 0; i < 11; i++) {
      const targetId = i % 2 === 0 ? v1.session.playerId : v2.session.playerId;
      const res = await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, { targetId });
      killerAcks.push(res);
      if (i < 10) lastValidTarget = targetId;
    }

    expect(killerAcks.slice(0, 10).every((r) => r.ok)).toBe(true);
    expect(killerAcks[10]).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
    const room = server.roomStore.get(roomCode)!;
    expect(room.night!.killerSelections[k1.session.playerId]?.targetId).toBe(lastValidTarget);

    // 6B: Burst > 5 default events inside 2s on a fresh socket
    const burstSock = await connectTestClient(baseUrl);
    const defaultAcks: AckResponse<RoomSessionData>[] = [];
    for (let i = 0; i < 6; i++) {
      defaultAcks.push(
        await emitAck<RoomSessionData>(burstSock.socket, CLIENT_EVENTS.ROOM_CREATE, {
          displayName: `Burst${i}`,
        }),
      );
    }
    expect(defaultAcks.slice(0, 5).every((r) => r.ok)).toBe(true);
    expect(defaultAcks[5]).toMatchObject({ ok: false, code: 'RATE_LIMITED' });

    // 6C: Room cap at 20 players; 21st rejected with ROOM_FULL
    const capHost = await connectTestClient(baseUrl);
    const capCreate = await emitAck<RoomSessionData>(capHost.socket, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'CapHost',
    });
    expect(capCreate.ok).toBe(true);
    if (!capCreate.ok || !capCreate.data) throw new Error('cap room:create failed');
    const capCode = capCreate.data.roomCode;

    for (let i = 2; i <= 20; i++) {
      const p = await connectTestClient(baseUrl);
      const joinRes = await emitAck<RoomSessionData>(p.socket, CLIENT_EVENTS.ROOM_JOIN, {
        roomCode: capCode,
        displayName: `Member${i}`,
      });
      expect(joinRes.ok).toBe(true);
    }
    expect(server.roomStore.get(capCode)!.playerOrder).toHaveLength(20);

    const p21 = await connectTestClient(baseUrl);
    const fullRes = await emitAck<RoomSessionData>(p21.socket, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode: capCode,
      displayName: 'Member21',
    });
    expect(fullRes).toMatchObject({ ok: false, code: 'ROOM_FULL' });
    expect(server.roomStore.get(capCode)!.playerOrder).toHaveLength(20);
  });

  it('PERF-003: falls back automatically to HTTP polling when WebSocket upgrades are destroyed', async () => {
    const { baseUrl } = await createTestServer();
    const target = new URL(baseUrl);

    const proxy = http.createServer((req, res) => {
      const upstream = http.request(
        {
          hostname: target.hostname,
          port: Number(target.port),
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.pipe(res);
        },
      );
      upstream.on('error', () => {
        res.statusCode = 502;
        res.end('proxy error');
      });
      req.pipe(upstream);
    });
    proxy.on('upgrade', (_req, socket) => {
      socket.destroy();
    });

    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', () => resolve()));
    const proxyUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;

    try {
      const sock = ioClient(proxyUrl, {
        transports: ['websocket', 'polling'],
        tryAllTransports: true,
        autoConnect: true,
        reconnection: true,
        reconnectionDelay: 100,
      });
      sockets.push(sock);

      let snapshots: ClientGameSnapshot[] = [];
      sock.on(SERVER_EVENTS.STATE_SNAPSHOT, (s: ClientGameSnapshot) => snapshots.push(s));

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Polling fallback connect timeout')), 4_000);
        sock.once('connect', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      expect(sock.io.engine.transport.name).toBe('polling');

      const created = await emitAck<RoomSessionData>(sock, CLIENT_EVENTS.ROOM_CREATE, {
        displayName: 'FallbackHost',
      });
      expect(created.ok).toBe(true);
      if (!created.ok || !created.data) throw new Error('room:create failed');
      const sessionData = created.data;
      await waitForCondition(() => snapshots.length >= 1, 'initial snapshot over polling');
      expect(snapshots[snapshots.length - 1]!.me.displayName).toBe('FallbackHost');

      // Disconnect & reconnect to confirm state restoration without duplicate commands
      snapshots = [];
      const reconnectPromise = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Polling fallback reconnect timeout')), 4_000);
        sock.once('connect', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      sock.disconnect();
      sock.connect();
      await reconnectPromise;
      expect(sock.io.engine.transport.name).toBe('polling');

      const recon = await emitAck(sock, CLIENT_EVENTS.ROOM_RECONNECT, sessionData);
      expect(recon.ok).toBe(true);
      await waitForCondition(() => snapshots.length >= 1, 'restored snapshot over polling');
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0]!.roomCode).toBe(sessionData.roomCode);
    } finally {
      proxy.closeAllConnections();
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    }
  });

  it('PERF-004: unicasts same-socket foreground resync (1 snapshot, 0 peer snapshots) while broadcasting true reconnect and supersession', async () => {
    const { server, baseUrl, timers } = await createTestServer();
    const { host, clients, roomCode } = await createRoomWithPlayers(baseUrl, 5);
    await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      killerCount: 1,
      doctorCount: 1,
      policeCount: 1,
    });
    await startAndAckAll(clients, host);
    resetRateLimits(server, clients);
    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(host, (s) => s.phase === 'KILLER_PHASE', 'KILLER_PHASE');

    const killer = clients.find((c) => c.lastSnapshot!.me.role === 'KILLER')!;
    const peers = clients.filter((c) => c !== killer);
    for (const c of clients) {
      c.snapshots.length = 0;
      c.killerGrids.length = 0;
    }

    // 1. Same-socket foreground resync -> 1 snapshot to self, 0 to peers, private grid replayed
    const resyncAck = await emitAck(killer.socket, CLIENT_EVENTS.ROOM_RECONNECT, killer.session);
    expect(resyncAck.ok).toBe(true);
    await delay(50);
    expect(killer.snapshots).toHaveLength(1);
    expect(killer.killerGrids).toHaveLength(1);
    for (const peer of peers) {
      expect(peer.snapshots).toHaveLength(0);
    }

    // 2. True reconnect from disconnected socket -> broadcasts presence to peers
    for (const c of clients) c.snapshots.length = 0;
    killer.socket.disconnect();
    await waitForCondition(() => peers.every((p) => p.snapshots.length >= 1), 'disconnect broadcast');
    for (const c of clients) c.snapshots.length = 0;

    const reconClient = await connectTestClient(baseUrl);
    expect((await emitAck(reconClient.socket, CLIENT_EVENTS.ROOM_RECONNECT, killer.session)).ok).toBe(true);
    await waitForCondition(() => peers.every((p) => p.snapshots.length >= 1), 'reconnect broadcast');
    expect(reconClient.snapshots).toHaveLength(1);

    // 3. Duplicate-tab supersession emits SESSION_SUPERSEDED and broadcasts to peers
    for (const c of clients) c.snapshots.length = 0;
    reconClient.snapshots.length = 0;
    const supersededPromise = waitForEvent<{ reason: string }>(
      reconClient.socket,
      SERVER_EVENTS.SESSION_SUPERSEDED,
    );
    const tab2 = await connectTestClient(baseUrl);
    expect((await emitAck(tab2.socket, CLIENT_EVENTS.ROOM_RECONNECT, killer.session)).ok).toBe(true);
    expect(await supersededPromise).toEqual({ reason: 'NEW_TAB_CONNECTED' });
    await waitForCondition(() => peers.every((p) => p.snapshots.length >= 1), 'supersession broadcast');
  });

  it('PERF-002: coalesces 10-player simultaneous room:ready, role:ack, and day:vote_confirm bursts into tiny public progress packets with exact state parity', async () => {
    const { server, baseUrl, timers } = await createTestServer();
    const { host, clients, roomCode } = await createRoomWithPlayers(baseUrl, 10);
    const room = server.roomStore.get(roomCode)!;

    const resetCounters = () => {
      for (const c of clients) {
        c.snapshots.length = 0;
        c.progressEvents.length = 0;
      }
    };
    const measure = () =>
      clients.reduce(
        (acc, c) => ({
          snapCount: acc.snapCount + c.snapshots.length,
          snapBytes:
            acc.snapBytes +
            c.snapshots.reduce((s, x) => s + Buffer.byteLength(JSON.stringify(x), 'utf8'), 0),
          progCount: acc.progCount + c.progressEvents.length,
          progBytes:
            acc.progBytes +
            c.progressEvents.reduce((s, x) => s + Buffer.byteLength(JSON.stringify(x), 'utf8'), 0),
        }),
        { snapCount: 0, snapBytes: 0, progCount: 0, progBytes: 0 },
      );

    // 1. 9 simultaneous room:ready toggles (guests default ready=true on join)
    resetCounters();
    await Promise.all(
      clients.slice(1).map((c) => emitAck(c.socket, CLIENT_EVENTS.ROOM_READY, { ready: false })),
    );
    await delay(250);
    const readyMetrics = measure();
    expect(readyMetrics.snapCount).toBe(0);
    expect(readyMetrics.progCount).toBeGreaterThanOrEqual(10);
    expect(readyMetrics.progCount).toBeLessThanOrEqual(30); // 1–3 coalesced waves × 10 sockets (vs 90 snapshots)
    expect(readyMetrics.progBytes).toBeLessThan(20_000); // vs ~178 KB baseline
    expect(host.lastSnapshot!.players.filter((p) => !p.isHost && p.lobbyReady)).toHaveLength(0);

    // Mark all 9 guests ready again before starting
    await Promise.all(
      clients.slice(1).map((c) => emitAck(c.socket, CLIENT_EVENTS.ROOM_READY, { ready: true })),
    );
    await delay(250);
    expect(host.lastSnapshot!.players.filter((p) => !p.isHost && p.lobbyReady)).toHaveLength(9);

    // Zero private keys in progress packets
    for (const ev of host.progressEvents) {
      const json = JSON.stringify(ev);
      expect(json).not.toContain('role');
      expect(json).not.toContain('sessionToken');
    }

    // Start match -> ROLE_REVEAL
    expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {})).ok).toBe(true);
    await Promise.all(clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'ROLE_REVEAL', 'ROLE_REVEAL')));

    // 2. 9 simultaneous role:ack (leaves 1 un-acked so no transition)
    resetCounters();
    await Promise.all(
      clients.slice(0, 9).map((c) => emitAck(c.socket, CLIENT_EVENTS.ROLE_ACK, {})),
    );
    await delay(250);
    const ackMetrics = measure();
    expect(ackMetrics.snapCount).toBe(0);
    expect(ackMetrics.progCount).toBeGreaterThanOrEqual(10);
    expect(ackMetrics.progCount).toBeLessThanOrEqual(30);
    expect(ackMetrics.progBytes).toBeLessThan(20_000); // vs ~181 KB baseline
    expect(host.lastSnapshot!.players.filter((p) => p.roleAcked)).toHaveLength(9);

    // Complete role reveal & advance to VOTING
    expect((await emitAck(clients[9]!.socket, CLIENT_EVENTS.ROLE_ACK, {})).ok).toBe(true);
    await waitForSnapshot(host, (s) => s.phase === 'NIGHT_START', 'NIGHT_START');
    resetRateLimits(server, clients);
    while (room.phase !== 'VOTING') {
      if (room.phase === 'DISCUSSION') {
        expect((await emitAck(host.socket, CLIENT_EVENTS.HOST_END_DISCUSSION, {})).ok).toBe(true);
      } else {
        timers.triggerPhaseExpiry(roomCode);
      }
      await delay(10);
    }
    await Promise.all(clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'VOTING', 'VOTING')));

    // 3. 9 simultaneous day:vote_confirm (leaves 1 un-voted so no transition)
    resetCounters();
    await Promise.all(
      clients.slice(0, 9).map((c) =>
        emitAck(c.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'SKIP' }),
      ),
    );
    await delay(250);
    const voteMetrics = measure();
    expect(voteMetrics.snapCount).toBe(0);
    expect(voteMetrics.progCount).toBeGreaterThanOrEqual(10);
    expect(voteMetrics.progCount).toBeLessThanOrEqual(30);
    expect(voteMetrics.progBytes).toBeLessThan(10_000); // vs ~221 KB baseline
    expect(host.lastSnapshot!.voteContext?.submittedCount).toBe(9);
    expect(host.lastSnapshot!.voteContext?.totalLivingCount).toBe(10);
    expect(host.lastSnapshot!.voteContext?.revealedTally).toBeNull();
  });
});
