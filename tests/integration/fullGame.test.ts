import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SERVER_EVENTS,
  SESSION_TOKEN_LENGTH,
  type AckResponse,
  type AudioCueDTO,
  type ClientGameSnapshot,
  type KillerGridDTO,
  type PoliceResultDTO,
  type RoomSessionData,
  type RoomState,
  type StateProgressDTO,
} from '@mafia/shared';
import { applyStateProgress } from '../../packages/client/src/store/useGameStore.js';
import { buildServer, type BuiltServer } from '../../packages/server/src/app.js';
import { loadConfig } from '../../packages/server/src/config.js';
import { setNightPhaseOrderOverrideForTesting } from '../../packages/server/src/engine/gameEngine.js';

interface TestClient {
  socket: ClientSocket;
  session: RoomSessionData;
  snapshots: ClientGameSnapshot[];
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

const FORBIDDEN_DEEP_KEYS = [
  'sessionTokenHash',
  'activeSocketId',
  'normalizedName',
  'killerSelections',
  'doctorSaves',
  'policeChecks',
  'policeResults',
  'votes',
  'privateNightHistory',
  'resolvedKillerTargetId',
  'killerLockedTargetId',
  'signal',
] as const;

const SIGNAL_STRINGS = ['POLICE_Q', 'DOCTOR_Q', 'DANGEROUS', 'TRUST_ME'] as const;
const ROOM_CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);
const SESSION_TOKEN_RE = new RegExp(`^[A-Za-z0-9_-]{${SESSION_TOKEN_LENGTH}}$`);

function collectKeys(obj: unknown, out = new Set<string>()): Set<string> {
  if (obj === null || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const item of obj) collectKeys(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    out.add(k);
    collectKeys(v, out);
  }
  return out;
}

function assertCleanSnapshot(snapshot: ClientGameSnapshot): void {
  const keys = collectKeys(snapshot);
  for (const forbidden of FORBIDDEN_DEEP_KEYS) {
    expect(keys.has(forbidden), `Forbidden key "${forbidden}" leaked in snapshot`).toBe(false);
  }
  const json = JSON.stringify(snapshot);
  for (const sig of SIGNAL_STRINGS) {
    expect(json, `Signal string "${sig}" leaked in snapshot`).not.toContain(sig);
  }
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

describe('Integration: full 8-player multi-match lifecycle (T5.2)', () => {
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

  async function createTestServer(): Promise<{ server: BuiltServer; baseUrl: string; timers: TimerController }> {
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
      lastSnapshot: null,
      audioCues: [],
      killerGrids: [],
      policeResults: [],
    };

    // Attach listeners before emitting any command so fast localhost broadcasts are never missed
    socket.on(SERVER_EVENTS.STATE_SNAPSHOT, (snap: ClientGameSnapshot) => {
      client.snapshots.push(snap);
      client.lastSnapshot = snap;
    });
    socket.on(SERVER_EVENTS.STATE_PROGRESS, (progress: StateProgressDTO) => {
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

  function clearEventBuffers(clients: readonly TestClient[]): void {
    for (const c of clients) {
      c.audioCues.length = 0;
      c.killerGrids.length = 0;
      c.policeResults.length = 0;
    }
  }

  it('runs complete 8-player match (2K/1D/1P/4V): lobby, roles, Night 1 unanimity/save/check, vote tie -> RUNOFF w/ SKIP, Night 2 dead-Killer isolation, CITY win, privacy scan, Play Again, and Match 2 start', async () => {
    const { server, baseUrl, timers } = await createTestServer();

    // 1. Lobby, room code, session token, duplicate name & invalid config validation
    const host = await connectTestClient(baseUrl);
    const createRes = await emitAck<RoomSessionData>(host.socket, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'Host',
    });
    expect(createRes.ok).toBe(true);
    if (!createRes.ok || !createRes.data) throw new Error('room:create failed');
    host.session = createRes.data;
    const roomCode = host.session.roomCode;

    expect(roomCode).toMatch(ROOM_CODE_RE);
    expect(host.session.sessionToken).toMatch(SESSION_TOKEN_RE);

    const hostLobbySnap = await waitForSnapshot(host, (s) => s.phase === 'LOBBY', 'host lobby snapshot');
    expect(hostLobbySnap.me.isHost).toBe(true);
    expect(hostLobbySnap.me.isAlive).toBe(true);

    const clients: TestClient[] = [host];
    for (let i = 2; i <= 8; i++) {
      const c = await connectTestClient(baseUrl);
      const joinRes = await emitAck<RoomSessionData>(c.socket, CLIENT_EVENTS.ROOM_JOIN, {
        roomCode,
        displayName: `Player${i}`,
      });
      expect(joinRes.ok).toBe(true);
      if (!joinRes.ok || !joinRes.data) throw new Error(`room:join Player${i} failed`);
      c.session = joinRes.data;
      clients.push(c);
    }

    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.players.length === 8, '8 players in lobby')),
    );

    // SRS-NFR-002: projected state:snapshot JSON <= 2 KB in LOBBY
    for (const c of clients) {
      expect(Buffer.byteLength(JSON.stringify(c.lastSnapshot), 'utf8')).toBeLessThanOrEqual(2048);
    }

    // Duplicate case-insensitive display name rejected
    const dupClient = await connectTestClient(baseUrl);
    const dupRes = await emitAck(dupClient.socket, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode,
      displayName: 'hOsT',
    });
    expect(dupRes).toMatchObject({ ok: false, code: 'NAME_TAKEN' });
    dupClient.socket.disconnect();

    // Invalid config (4 Killers vs 4 non-Killers) fails room:start without mutating LOBBY
    const badCfg = await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      killerCount: 4,
      doctorCount: 1,
      policeCount: 1,
    });
    expect(badCfg.ok).toBe(true);
    const badStart = await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    expect(badStart).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(server.roomStore.get(roomCode)!.phase).toBe('LOBBY');

    // Valid config: 2K, 1D, 1P, 4V auto, RUNOFF, 5s wake buffer + 30s night action
    const validCfg = await emitAck(host.socket, CLIENT_EVENTS.ROOM_CONFIG_UPDATE, {
      killerCount: 2,
      doctorCount: 1,
      policeCount: 1,
      gameMode: 'CLASSIC',
      tieBreakRule: 'RUNOFF',
      wakeBufferSec: 5,
      nightActionSec: 30,
      discussionSec: 120,
      votingSec: 45,
    });
    expect(validCfg.ok).toBe(true);

    // 2. Private role assignment & Host isolation (SRS-FR-009..012)
    resetRateLimits(server, clients);
    for (const socket of clients.filter((c) => c !== host).map((c) => c.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    const startRes = await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    expect(startRes.ok).toBe(true);

    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'ROLE_REVEAL', 'ROLE_REVEAL')),
    );
    // SRS-NFR-002: projected state:snapshot JSON <= 2 KB in ROLE_REVEAL
    for (const c of clients) {
      expect(Buffer.byteLength(JSON.stringify(c.lastSnapshot), 'utf8')).toBeLessThanOrEqual(2048);
    }

    const killers = clients.filter((c) => c.lastSnapshot!.me.role === 'KILLER');
    const doctors = clients.filter((c) => c.lastSnapshot!.me.role === 'DOCTOR');
    const police = clients.filter((c) => c.lastSnapshot!.me.role === 'POLICE');
    const villagers = clients.filter((c) => c.lastSnapshot!.me.role === 'VILLAGER');
    expect(killers).toHaveLength(2);
    expect(doctors).toHaveLength(1);
    expect(police).toHaveLength(1);
    expect(villagers).toHaveLength(4);

    const k1 = killers[0]!;
    const k2 = killers[1]!;
    const doc = doctors[0]!;
    const pol = police[0]!;
    const v1 = villagers[0]!;
    const v2 = villagers[1]!;
    const v3 = villagers[2]!;
    const v4 = villagers[3]!;

    for (const c of clients) {
      const snap = c.lastSnapshot!;
      assertCleanSnapshot(snap);
      expect(snap.players.every((p) => p.revealedRole === undefined && !('revealedIsKiller' in p))).toBe(true);
      if (snap.me.role === 'KILLER') {
        expect(snap.me.team).toBe('MAFIA');
        expect(snap.me.fellowKillerIds).toHaveLength(1);
        expect(snap.me.fellowKillerIds).not.toContain(snap.me.id);
      } else {
        expect(snap.me.team).toBe('CITY');
        expect(snap.me.fellowKillerIds).toBeUndefined();
      }
    }

    // All 8 players ack -> NIGHT_START + Host-only NIGHT_FALL cue
    clearEventBuffers(clients);
    for (const c of clients) {
      const ackRes = await emitAck(c.socket, CLIENT_EVENTS.ROLE_ACK, {});
      expect(ackRes.ok).toBe(true);
    }

    await waitForSnapshot(host, (s) => s.phase === 'NIGHT_START', 'NIGHT_START');
    await delay(30);
    expect(host.audioCues.map((c) => c.cueId)).toEqual(['NIGHT_FALL']);
    for (const c of clients.slice(1)) {
      expect(c.audioCues).toHaveLength(0);
    }
    const room = server.roomStore.get(roomCode)!;
    expect(timers.pending.get(roomCode)?.durationMs).toBe(12_000);

    // 3. Night 1: Killer grid + chips + early unanimous lock (no early exit), Doctor self-save, Police check
    clearEventBuffers(clients);
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'KILLER_PHASE', 'KILLER_PHASE')),
    );

    const night1EndsAt = room.phaseEndsAt!;
    expect(night1EndsAt - room.phaseStartedAt!).toBe(35_000);
    expect(room.wakeBufferEndsAt! - room.phaseStartedAt!).toBe(5_000);
    expect(timers.pending.get(roomCode)?.durationMs).toBe(35_000);
    expect(host.audioCues.map((c) => c.cueId)).toEqual(['KILLERS_WAKE']);
    for (const c of clients.slice(1)) {
      expect(c.audioCues).toHaveLength(0);
    }
    for (const c of clients) {
      expect(Buffer.byteLength(JSON.stringify(c.lastSnapshot), 'utf8')).toBeLessThanOrEqual(2048);
    }

    // Clear initial grid broadcast emitted on entering KILLER_PHASE
    clearEventBuffers(clients);

    // Killer 1 highlights Doctor with POLICE_Q signal (not submitted yet)
    const k1Sel = await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: doc.session.playerId,
      signal: 'POLICE_Q',
      submit: false,
    });
    expect(k1Sel.ok).toBe(true);
    await waitForCondition(
      () => k1.killerGrids.length >= 1 && k2.killerGrids.length >= 1,
      'both living killers receive first grid update',
    );
    expect(k1.killerGrids[k1.killerGrids.length - 1]).toEqual({
      nightNumber: 1,
      selections: {
        [k1.session.playerId]: { targetId: doc.session.playerId, signal: 'POLICE_Q', submitted: false },
      },
      isLocked: false,
      lockedTargetId: null,
      confirmedIds: [],
      allConfirmed: false,
    });

    // Matching highlight alone does NOT lock until both Killers explicitly click Submit
    const k2Pick = await emitAck(k2.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: doc.session.playerId,
      signal: 'DANGEROUS',
      submit: false,
    });
    expect(k2Pick.ok).toBe(true);
    await waitForCondition(
      () => k1.killerGrids.some((g) => Boolean(g.selections[k2.session.playerId])),
      'k1 sees k2 highlight',
    );
    expect(k1.killerGrids[k1.killerGrids.length - 1]?.isLocked).toBe(false);

    // Killer 1 submits -> still unlocked until Killer 2 also submits
    const k1Submit = await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: doc.session.playerId,
      signal: 'POLICE_Q',
      submit: true,
    });
    expect(k1Submit.ok).toBe(true);
    await waitForCondition(
      () => k2.killerGrids.some((g) => g.selections[k1.session.playerId]?.submitted === true),
      'k2 sees k1 submitted',
    );
    expect(k2.killerGrids[k2.killerGrids.length - 1]?.isLocked).toBe(false);

    // Killer 2 submits matching Doctor -> triggers early unanimous lock
    const k2Sel = await emitAck(k2.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: doc.session.playerId,
      signal: 'DANGEROUS',
      submit: true,
    });
    expect(k2Sel.ok).toBe(true);
    await waitForCondition(
      () =>
        k1.killerGrids.some((g) => g.isLocked) &&
        k2.killerGrids.some((g) => g.isLocked),
      'both living killers receive unanimous lock grid update',
    );
    expect(k2.killerGrids[k2.killerGrids.length - 1]).toMatchObject({
      isLocked: true,
      lockedTargetId: doc.session.playerId,
    });

    // Post-lock selection rejected
    const postLock = await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: v1.session.playerId,
    });
    expect(postLock).toMatchObject({ ok: false, code: 'ALREADY_SUBMITTED' });

    // Confirm phase keeps nominal deadline for sleeping players & auto-schedules 2s wind-down for Killers
    await delay(80);
    expect(room.phase).toBe('KILLER_PHASE');
    expect(room.phaseEndsAt).toBe(night1EndsAt);
    expect(room.internalPhaseEndsAt).not.toBeNull();
    expect(server.timerScheduler.hasPhaseTimer(roomCode)).toBe(true);
    expect(host.audioCues.some((c) => c.cueId === 'DOCTOR_WAKE')).toBe(false);
    for (const nonKiller of [doc, pol, ...villagers]) {
      expect(nonKiller.killerGrids).toHaveLength(0);
    }

    // Unanimous killer submit already auto-confirmed & shortened internal timer to 2s wind-down
    expect(timers.pending.get(roomCode)?.durationMs).toBe(2_000);
    expect((await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_CONFIRM, {})).ok).toBe(true);
    expect((await emitAck(k2.socket, CLIENT_EVENTS.NIGHT_KILLER_CONFIRM, {})).ok).toBe(true);
    await waitForCondition(
      () => k1.killerGrids.some((g) => g.allConfirmed === true),
      'all Killers confirmed final kill',
    );
    expect(timers.pending.get(roomCode)?.durationMs).toBe(2_000);
    expect(room.phaseEndsAt).toBe(night1EndsAt);
    expect(room.internalPhaseEndsAt).not.toBeNull();

    // Advance KILLER_PHASE -> NIGHT_SLEEP (4s, KILLERS_SLEEP) -> DOCTOR_PHASE (DOCTOR_WAKE)
    clearEventBuffers(clients);
    resetRateLimits(server, clients);
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'NIGHT_SLEEP', 'KILLER NIGHT_SLEEP')),
    );
    expect(room.night!.killerSelections).toEqual({});
    expect(room.night!.killerLockedTargetId).toBeNull();
    expect(timers.pending.get(roomCode)?.durationMs).toBe(6_000);
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'DOCTOR_PHASE', 'DOCTOR_PHASE')),
    );
    expect(host.audioCues.map((c) => c.cueId)).toEqual(['KILLERS_SLEEP', 'DOCTOR_WAKE']);

    // Doctor self-save (also saves Killers' target!) + duplicate rejected
    const docSave = await emitAck(doc.socket, CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, {
      targetId: doc.session.playerId,
    });
    expect(docSave.ok).toBe(true);
    const docDup = await emitAck(doc.socket, CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, {
      targetId: v1.session.playerId,
    });
    expect(docDup).toMatchObject({ ok: false, code: 'ALREADY_SUBMITTED' });

    // Advance DOCTOR_PHASE -> NIGHT_SLEEP (8s) -> POLICE_PHASE
    clearEventBuffers(clients);
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'NIGHT_SLEEP', 'DOCTOR NIGHT_SLEEP')),
    );
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'POLICE_PHASE', 'POLICE_PHASE')),
    );
    expect(host.audioCues.map((c) => c.cueId)).toEqual(['DOCTOR_SLEEP', 'POLICE_WAKE']);

    // Police self-check rejected; checking k1 returns private police:result strictly to Police
    const polSelf = await emitAck(pol.socket, CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, {
      targetId: pol.session.playerId,
    });
    expect(polSelf).toMatchObject({ ok: false, code: 'INVALID_TARGET' });

    const polCheck = await emitAck(pol.socket, CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, {
      targetId: k1.session.playerId,
    });
    expect(polCheck.ok).toBe(true);
    await waitForCondition(() => pol.policeResults.length === 1, 'police receives private result');
    await delay(30);
    expect(pol.policeResults[0]).toEqual({
      nightNumber: 1,
      targetId: k1.session.playerId,
      targetName: k1.lastSnapshot!.me.displayName,
      isKiller: true,
    });
    for (const other of clients.filter((c) => c !== pol)) {
      expect(other.policeResults).toHaveLength(0);
    }

    // 4. Dawn resolution (saved!), Discussion, Day 1 Voting tie -> RUNOFF w/ SKIP
    clearEventBuffers(clients);
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'NIGHT_SLEEP', 'POLICE NIGHT_SLEEP')),
    );
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'DAY_ANNOUNCEMENT', 'DAY_ANNOUNCEMENT')),
    );
    await delay(20);
    expect(host.audioCues.map((c) => c.cueId)).toEqual(['POLICE_SLEEP', 'DAWN_WAKE', 'NOBODY_DIED']);
    expect(clients.every((c) => c.lastSnapshot!.me.isAlive)).toBe(true);

    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'DISCUSSION', 'DISCUSSION')),
    );
    resetRateLimits(server, clients);
    const endDisc1 = await emitAck(host.socket, CLIENT_EVENTS.HOST_END_DISCUSSION, {});
    expect(endDisc1.ok).toBe(true);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'VOTING', 'VOTING round 1')),
    );
    // SRS-NFR-002: INITIAL voting with 8 living 36-char UUIDs in eligibleCandidateIds + Night 1 publicHistory is just over 2 KB (~2.1–2.3 KB)
    for (const c of clients) {
      expect(Buffer.byteLength(JSON.stringify(c.lastSnapshot), 'utf8')).toBeLessThanOrEqual(2560);
    }

    // Self-vote rejected
    const selfVote = await emitAck(v1.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, {
      targetId: v1.session.playerId,
    });
    expect(selfVote).toMatchObject({ ok: false, code: 'INVALID_TARGET' });

    // Cast 7 of 8 votes -> secret before resolution
    expect((await emitAck(pol.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: k1.session.playerId })).ok).toBe(true);
    expect((await emitAck(doc.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: k1.session.playerId })).ok).toBe(true);
    expect((await emitAck(v1.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: k1.session.playerId })).ok).toBe(true);
    expect((await emitAck(k1.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: v2.session.playerId })).ok).toBe(true);
    expect((await emitAck(k2.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: v2.session.playerId })).ok).toBe(true);
    expect((await emitAck(v3.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: v2.session.playerId })).ok).toBe(true);
    expect((await emitAck(v2.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'SKIP' })).ok).toBe(true);

    const midVoteSnap = await waitForSnapshot(
      host,
      (s) => s.voteContext?.submittedCount === 7,
      '7 votes submitted',
    );
    expect(midVoteSnap.voteContext?.revealedTally).toBeNull();
    assertCleanSnapshot(midVoteSnap);

    // 8th vote creates 2-way tie (k1: 3, v2: 3, SKIP: 2) -> VOTE_TIE_DEFENSE -> VOTE_TIE_ROUND (RUNOFF, allowSkip: true)
    clearEventBuffers(clients);
    expect((await emitAck(v4.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'SKIP' })).ok).toBe(true);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'VOTE_TIE_DEFENSE', 'VOTE_TIE_DEFENSE')),
    );
    await waitForCondition(
      () => host.audioCues.some((c) => c.cueId === 'CHIME_SOFT'),
      'CHIME_SOFT cue on tie defense',
    );
    const defenseCtx = host.lastSnapshot!.voteContext!;
    expect(defenseCtx.revealedTally).toEqual({
      [k1.session.playerId]: 3,
      [v2.session.playerId]: 3,
      SKIP: 2,
    });
    expect([...(defenseCtx.tiedPlayerIds ?? [])].sort()).toEqual(
      [k1.session.playerId, v2.session.playerId].sort(),
    );
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'VOTE_TIE_ROUND', 'VOTE_TIE_ROUND')),
    );
    const runoffCtx = host.lastSnapshot!.voteContext!;
    expect(runoffCtx.round).toBe(2);
    expect(runoffCtx.mode).toBe('RUNOFF');
    expect(runoffCtx.allowSkip).toBe(true);
    expect([...runoffCtx.eligibleCandidateIds].sort()).toEqual(
      [k1.session.playerId, v2.session.playerId].sort(),
    );

    // Ineligible non-tied target rejected in RUNOFF
    resetRateLimits(server, clients);
    const badRunoff = await emitAck(doc.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, {
      targetId: v3.session.playerId,
    });
    expect(badRunoff).toMatchObject({ ok: false, code: 'INVALID_TARGET' });

    // SKIP is accepted in RUNOFF; eliminate k1 (6 vs 1 vs 1) -> VOTE_RESOLUTION -> NIGHT_START
    clearEventBuffers(clients);
    expect((await emitAck(k1.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'SKIP' })).ok).toBe(true);
    expect((await emitAck(k2.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: v2.session.playerId })).ok).toBe(true);
    for (const voter of [doc, pol, v1, v2, v3, v4]) {
      expect((await emitAck(voter.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: k1.session.playerId })).ok).toBe(true);
    }

    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'VOTE_RESOLUTION', 'Day 1 VOTE_RESOLUTION')),
    );
    expect(k1.lastSnapshot!.me.isAlive).toBe(false);
    const day1Result = host.lastSnapshot!.publicHistory[host.lastSnapshot!.publicHistory.length - 1]!;
    expect(day1Result.eliminatedPlayerId).toBe(k1.session.playerId);
    expect(day1Result.voteTally).toEqual({
      [k1.session.playerId]: 6,
      [v2.session.playerId]: 1,
      SKIP: 1,
    });
    await waitForCondition(
      () => host.audioCues.some((c) => c.cueId === 'CHIME_SOFT'),
      'CHIME_SOFT cue on Day 1 vote resolution',
    );
    timers.triggerPhaseExpiry(roomCode);

    await Promise.all(
      clients.map((c) =>
        waitForSnapshot(c, (s) => s.phase === 'NIGHT_START' && s.roundNumber === 2, 'Night 2 start'),
      ),
    );
    expect(k1.lastSnapshot!.me.isAlive).toBe(false);

    // Night 2: verify eliminated Killer k1 is removed from :killers and gets PLAYER_DEAD
    resetRateLimits(server, clients);
    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'KILLER_PHASE' && s.roundNumber === 2, 'Night 2 KILLER_PHASE')),
    );
    clearEventBuffers(clients);

    const k2Night2 = await emitAck(k2.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: v1.session.playerId,
      signal: 'TRUST_ME',
    });
    expect(k2Night2.ok).toBe(true);
    await waitForCondition(() => k2.killerGrids.length >= 1, 'living Killer k2 receives Night 2 grid');
    await delay(30);
    expect(k1.killerGrids).toHaveLength(0);
    for (const other of [doc, pol, ...villagers]) {
      expect(other.killerGrids).toHaveLength(0);
    }

    // Dead Killer action returns PLAYER_DEAD
    const deadKillerAct = await emitAck(k1.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: v2.session.playerId,
    });
    expect(deadKillerAct).toMatchObject({ ok: false, code: 'PLAYER_DEAD' });

    // Finish Night 2 -> v1 eliminated at dawn
    timers.triggerPhaseExpiry(roomCode); // KILLER NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DOCTOR_PHASE
    await waitForSnapshot(doc, (s) => s.phase === 'DOCTOR_PHASE' && s.roundNumber === 2, 'Night 2 DOCTOR_PHASE');
    expect((await emitAck(doc.socket, CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, { targetId: v2.session.playerId })).ok).toBe(true);

    timers.triggerPhaseExpiry(roomCode); // DOCTOR NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // POLICE_PHASE
    await waitForSnapshot(pol, (s) => s.phase === 'POLICE_PHASE' && s.roundNumber === 2, 'Night 2 POLICE_PHASE');
    expect((await emitAck(pol.socket, CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, { targetId: k2.session.playerId })).ok).toBe(true);

    clearEventBuffers(clients);
    timers.triggerPhaseExpiry(roomCode); // POLICE NIGHT_SLEEP
    timers.triggerPhaseExpiry(roomCode); // DAY_ANNOUNCEMENT
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'DAY_ANNOUNCEMENT' && s.roundNumber === 2, 'Day 2 announcement')),
    );
    await delay(20);
    expect(v1.lastSnapshot!.me.isAlive).toBe(false);
    expect(host.audioCues.map((c) => c.cueId)).toEqual([
      'POLICE_SLEEP',
      'DAWN_WAKE',
      'PLAYER_ELIMINATED_NIGHT',
    ]);
    expect(host.audioCues[2]?.playerName).toBe(v1.lastSnapshot!.me.displayName);

    // Day 2 vote -> eliminate k2 -> CITY win
    timers.triggerPhaseExpiry(roomCode);
    await waitForSnapshot(host, (s) => s.phase === 'DISCUSSION' && s.roundNumber === 2, 'Day 2 discussion');
    resetRateLimits(server, clients);
    expect((await emitAck(host.socket, CLIENT_EVENTS.HOST_END_DISCUSSION, {})).ok).toBe(true);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'VOTING' && s.roundNumber === 2, 'Day 2 voting')),
    );

    // Dead player voting rejected
    const deadVote = await emitAck(v1.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, {
      targetId: k2.session.playerId,
    });
    expect(deadVote).toMatchObject({ ok: false, code: 'PLAYER_DEAD' });

    clearEventBuffers(clients);
    expect((await emitAck(k2.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: 'SKIP' })).ok).toBe(true);
    for (const city of [doc, pol, v2, v3, v4]) {
      expect((await emitAck(city.socket, CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: k2.session.playerId })).ok).toBe(true);
    }

    // 5. Vote Resolution -> Game Over privacy scan & consecutive match replay (Play Again -> Match 2)
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'VOTE_RESOLUTION', 'Day 2 VOTE_RESOLUTION')),
    );
    await waitForCondition(
      () => host.audioCues.some((c) => c.cueId === 'CHIME_SOFT'),
      'CHIME_SOFT cue on Day 2 vote resolution',
    );
    clearEventBuffers(clients);
    timers.triggerPhaseExpiry(roomCode);

    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'GAME_OVER', 'GAME_OVER')),
    );
    await delay(20);
    expect(host.audioCues.map((c) => c.cueId)).toEqual(['CITY_WINS']);
    for (const nonHost of clients.slice(1)) {
      expect(nonHost.audioCues).toHaveLength(0);
    }

    const summary = host.lastSnapshot!.gameOver!;
    for (const client of clients) {
      expect(client.lastSnapshot!.gameOver).toEqual(summary);
    }
    expect(summary.winner).toBe('CITY');
    expect(summary.durationSec).toBeGreaterThanOrEqual(0);
    expect(summary.totalNights).toBe(2);
    expect(summary.players).toHaveLength(8);
    expect(summary.nightRecords).toHaveLength(2);
    expect(summary.nightRecords[0]?.wasSaved).toBe(true);
    expect(summary.nightRecords[0]?.policeInvestigations).toHaveLength(1);
    expect(summary.nightRecords[1]?.wasSaved).toBe(false);
    expect(summary.voteHistory.length).toBeGreaterThanOrEqual(2);

    // Zero killerSelections or signal chip strings anywhere in any player's GAME_OVER snapshot
    for (const c of clients) {
      assertCleanSnapshot(c.lastSnapshot!);
      const gameOverJson = JSON.stringify(c.lastSnapshot!.gameOver);
      expect(gameOverJson).not.toContain('killerSelections');
      for (const sig of SIGNAL_STRINGS) {
        expect(gameOverJson).not.toContain(sig);
      }
    }

    // Play Again preserves connected players & config, resets roles/history/timers
    const namesBefore = host.lastSnapshot!.players.map((p) => p.displayName);
    const configBefore = host.lastSnapshot!.config;
    resetRateLimits(server, clients);
    expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_PLAY_AGAIN, {})).ok).toBe(true);

    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'LOBBY', 'Match 2 LOBBY')),
    );
    expect(server.timerScheduler.hasPhaseTimer(roomCode)).toBe(false);
    expect(host.lastSnapshot!.players.map((p) => p.displayName)).toEqual(namesBefore);
    expect(host.lastSnapshot!.config).toEqual(configBefore);
    expect(host.lastSnapshot!.roundNumber).toBe(0);
    expect(host.lastSnapshot!.publicHistory).toEqual([]);
    expect(host.lastSnapshot!.gameOver).toBeNull();
    expect(clients.every((c) => c.lastSnapshot!.me.isAlive && c.lastSnapshot!.me.role === null)).toBe(true);

    expect(host.lastSnapshot!.players.every((p) => p.isHost ? p.lobbyReady === undefined : p.lobbyReady === true)).toBe(true);
    // Start Match 2 and verify clean Night 1 Killer channel isolation
    for (const socket of clients.filter((c) => c !== host).map((c) => c.socket)) {
      expect((await emitAck(socket, CLIENT_EVENTS.ROOM_READY, { ready: true })).ok).toBe(true);
    }
    expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {})).ok).toBe(true);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'ROLE_REVEAL', 'Match 2 ROLE_REVEAL')),
    );

    const m2Killers = clients.filter((c) => c.lastSnapshot!.me.role === 'KILLER');
    const m2NonKillers = clients.filter((c) => c.lastSnapshot!.me.role !== 'KILLER');
    expect(m2Killers).toHaveLength(2);
    expect(clients.filter((c) => c.lastSnapshot!.me.role === 'DOCTOR')).toHaveLength(1);
    expect(clients.filter((c) => c.lastSnapshot!.me.role === 'POLICE')).toHaveLength(1);
    expect(clients.filter((c) => c.lastSnapshot!.me.role === 'VILLAGER')).toHaveLength(4);

    for (const c of clients) {
      expect((await emitAck(c.socket, CLIENT_EVENTS.ROLE_ACK, {})).ok).toBe(true);
    }
    await waitForSnapshot(host, (s) => s.phase === 'NIGHT_START' && s.roundNumber === 1, 'Match 2 NIGHT_START');

    timers.triggerPhaseExpiry(roomCode);
    await Promise.all(
      clients.map((c) => waitForSnapshot(c, (s) => s.phase === 'KILLER_PHASE' && s.roundNumber === 1, 'Match 2 KILLER_PHASE')),
    );

    clearEventBuffers(clients);
    const m2Pick = await emitAck(m2Killers[0]!.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
      targetId: m2NonKillers[0]!.session.playerId,
    });
    expect(m2Pick.ok).toBe(true);
    await waitForCondition(
      () => m2Killers[0]!.killerGrids.length >= 1 && m2Killers[1]!.killerGrids.length >= 1,
      'Match 2 killers receive grid update',
    );
    await delay(30);
    for (const nonKiller of m2NonKillers) {
      expect(nonKiller.killerGrids).toHaveLength(0);
    }
  });
});
