import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type AckResponse,
  type AudioCueDTO,
  type ClientGameSnapshot,
  type KillerGridDTO,
  type RoomSessionData,
  type StateProgressDTO,
} from '@mafia/shared';
import { applyStateProgress } from '../../packages/client/src/store/useGameStore.js';
import { buildServer, type BuiltServer } from '../../packages/server/src/app.js';
import { loadConfig } from '../../packages/server/src/config.js';
import { AudioCueDispatcher } from '../../packages/server/src/services/audioCueDispatcher.js';
import { DemoBotRunner, verifyDemoCredentials } from '../../packages/server/src/services/demoBotRunner.js';
import { SessionManager } from '../../packages/server/src/services/sessionManager.js';
import { TimerScheduler } from '../../packages/server/src/services/timerScheduler.js';
import { RateLimiter } from '../../packages/server/src/socket/rateLimiter.js';
import { attachSocketGateway, type SocketGatewayHandle } from '../../packages/server/src/socket/socketGateway.js';
import { InMemoryRoomStore } from '../../packages/server/src/store/inMemoryRoomStore.js';

const FORBIDDEN_SNAPSHOT_KEYS = new Set([
  'sessionTokenHash',
  'activeSocketId',
  'normalizedName',
  'killerSelections',
  'signal',
  'doctorSaves',
  'policeChecks',
  'votes',
  'privateNightHistory',
  'passcode',
  'demoId',
]);

function collectForbiddenKeys(value: unknown, path = '$'): string[] {
  if (value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, idx) => collectForbiddenKeys(item, `${path}[${idx}]`));
  }
  const found: string[] = [];
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_SNAPSHOT_KEYS.has(k)) {
      found.push(`${path}.${k}`);
    }
    found.push(...collectForbiddenKeys(v, `${path}.${k}`));
  }
  return found;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function emitAck<T = undefined>(
  socket: ClientSocket,
  event: string,
  payload: unknown = {},
  timeoutMs = 3_000,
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
  timeoutMs = 3_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(10);
  }
  throw new Error(`Timed out waiting for condition: ${description}`);
}

async function connectClient(url: string): Promise<{
  socket: ClientSocket;
  snapshots: ClientGameSnapshot[];
  killerGrids: KillerGridDTO[];
  audioCues: AudioCueDTO[];
}> {
  const socket = ioClient(url, {
    transports: ['websocket'],
    autoConnect: true,
    reconnection: false,
  });
  const snapshots: ClientGameSnapshot[] = [];
  const killerGrids: KillerGridDTO[] = [];
  const audioCues: AudioCueDTO[] = [];

  socket.on(SERVER_EVENTS.STATE_SNAPSHOT, (snap: ClientGameSnapshot) => {
    snapshots.push(snap);
  });
  socket.on(SERVER_EVENTS.STATE_PROGRESS, (progress: StateProgressDTO) => {
    const last = snapshots[snapshots.length - 1];
    if (last) {
      const merged = applyStateProgress(last, progress);
      if (merged) {
        snapshots.push(merged);
      }
    }
  });
  socket.on(SERVER_EVENTS.KILLER_GRID_UPDATE, (grid: KillerGridDTO) => {
    killerGrids.push(grid);
  });
  socket.on(SERVER_EVENTS.AUDIO_CUE, (cue: AudioCueDTO) => {
    audioCues.push(cue);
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

  return { socket, snapshots, killerGrids, audioCues };
}

describe('Integration: Demo Mode (passcode gate & server-side bots)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function startBuiltServer(envOverrides: NodeJS.ProcessEnv): Promise<{
    server: BuiltServer;
    url: string;
  }> {
    const config = loadConfig({
      HOST: '127.0.0.1',
      PORT: '0',
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      ...envOverrides,
    });
    const server = await buildServer({ config });
    await server.app.listen({ host: config.host, port: config.port });
    const addr = server.app.server.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;
    cleanups.push(async () => {
      await server.close();
    });
    return { server, url };
  }

  it('verifyDemoCredentials rejects empty config and accepts case-insensitive ID with exact passcode', () => {
    expect(verifyDemoCredentials('mafia', 'demo2026', '', 'demo2026')).toBe(false);
    expect(verifyDemoCredentials('mafia', 'demo2026', 'mafia', '')).toBe(false);
    expect(verifyDemoCredentials('MAFIA', 'demo2026', 'mafia', 'demo2026')).toBe(true);
    expect(verifyDemoCredentials('mafia', 'DEMO2026', 'mafia', 'demo2026')).toBe(false);
    expect(verifyDemoCredentials('wrong', 'demo2026', 'mafia', 'demo2026')).toBe(false);
  });

  it('rejects room:create_demo when DEMO_ACCESS_ID / DEMO_ACCESS_CODE are not configured', async () => {
    const { url } = await startBuiltServer({ DEMO_ACCESS_ID: '', DEMO_ACCESS_CODE: '' });
    const client = await connectClient(url);
    cleanups.push(async () => {
      client.socket.disconnect();
    });

    const res = await emitAck<RoomSessionData>(client.socket, CLIENT_EVENTS.ROOM_CREATE_DEMO, {
      demoId: 'mafia',
      passcode: 'demo2026',
      displayName: 'Host',
      totalPlayers: 8,
      preferredRole: 'KILLER',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('UNAUTHORIZED');
      expect(res.message).toContain('not enabled');
    }
  });

  it('rejects wrong credentials and creates 8-player and 10-player demo rooms with zero forbidden keys', async () => {
    const { url } = await startBuiltServer({
      DEMO_ACCESS_ID: 'mafia',
      DEMO_ACCESS_CODE: 'demo2026',
    });
    const client = await connectClient(url);
    cleanups.push(async () => {
      client.socket.disconnect();
    });

    const badPass = await emitAck<RoomSessionData>(client.socket, CLIENT_EVENTS.ROOM_CREATE_DEMO, {
      demoId: 'mafia',
      passcode: 'wrongpass',
      displayName: 'Host',
      totalPlayers: 8,
      preferredRole: 'RANDOM',
    });
    expect(badPass.ok).toBe(false);
    if (!badPass.ok) {
      expect(badPass.code).toBe('UNAUTHORIZED');
      expect(badPass.message).toContain('Invalid demo ID or passcode');
    }

    const badId = await emitAck<RoomSessionData>(client.socket, CLIENT_EVENTS.ROOM_CREATE_DEMO, {
      demoId: 'nope',
      passcode: 'demo2026',
      displayName: 'Host',
      totalPlayers: 8,
      preferredRole: 'RANDOM',
    });
    expect(badId.ok).toBe(false);
    if (!badId.ok) {
      expect(badId.code).toBe('UNAUTHORIZED');
    }

    const room8 = await emitAck<RoomSessionData>(client.socket, CLIENT_EVENTS.ROOM_CREATE_DEMO, {
      demoId: 'MAFIA',
      passcode: 'demo2026',
      displayName: 'Tester',
      totalPlayers: 8,
      preferredRole: 'KILLER',
    });
    expect(room8.ok).toBe(true);
    await waitForCondition(
      () => client.snapshots.some((s) => s.players.length === 8),
      '8-player lobby snapshot',
    );
    const snap8 = client.snapshots[client.snapshots.length - 1]!;
    expect(snap8.players).toHaveLength(8);
    expect(snap8.players.filter((p) => p.isConnected)).toHaveLength(8);
    expect(snap8.config.killerCount).toBe(2);
    expect(snap8.config.doctorCount).toBe(1);
    expect(snap8.config.policeCount).toBe(1);
    expect(collectForbiddenKeys(snap8)).toEqual([]);

    const room10 = await emitAck<RoomSessionData>(client.socket, CLIENT_EVENTS.ROOM_CREATE_DEMO, {
      demoId: 'mafia',
      passcode: 'demo2026',
      displayName: 'Tester',
      totalPlayers: 10,
      preferredRole: 'DOCTOR',
    });
    expect(room10.ok).toBe(true);
    await waitForCondition(
      () => client.snapshots.some((s) => s.players.length === 10),
      '10-player lobby snapshot',
    );
    const snap10 = client.snapshots[client.snapshots.length - 1]!;
    expect(snap10.players).toHaveLength(10);
    expect(snap10.me.isHost).toBe(true);
    expect(collectForbiddenKeys(snap10)).toEqual([]);
  });

  it('guarantees preferred KILLER role, auto-acks bots, follows human Killer tap to lock, and resolves Doctor/Police/Voting bots cleanly', async () => {
    const { setNightPhaseOrderOverrideForTesting } = await import('../../packages/server/src/engine/gameEngine.js');
    setNightPhaseOrderOverrideForTesting(['KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE']);
    cleanups.push(async () => {
      setNightPhaseOrderOverrideForTesting(null);
    });
    const httpServer: HttpServer = createServer();
    const roomStore = new InMemoryRoomStore();
    const sessionManager = new SessionManager(roomStore);
    const timerScheduler = new TimerScheduler({ getRoom: (code) => roomStore.get(code) });
    const demoBotRunner = new DemoBotRunner({ fastMode: true });
    let rateLimitNow = Date.now();
    const rateLimiter = new RateLimiter(() => rateLimitNow);
    const config = loadConfig({
      HOST: '127.0.0.1',
      PORT: '0',
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DEMO_ACCESS_ID: 'mafia',
      DEMO_ACCESS_CODE: 'demo2026',
    });

    const gateway: SocketGatewayHandle = attachSocketGateway(httpServer, {
      config,
      roomStore,
      sessionManager,
      timerScheduler,
      audioCueDispatcher: new AudioCueDispatcher(),
      demoBotRunner,
      rateLimiter,
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = httpServer.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;

    cleanups.push(async () => {
      demoBotRunner.clearAll();
      timerScheduler.clearAll();
      await gateway.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    });

    const host = await connectClient(url);
    cleanups.push(async () => {
      host.socket.disconnect();
    });

    const created = await emitAck<RoomSessionData>(host.socket, CLIENT_EVENTS.ROOM_CREATE_DEMO, {
      demoId: 'mafia',
      passcode: 'demo2026',
      displayName: 'Host',
      totalPlayers: 8,
      preferredRole: 'KILLER',
    });
    expect(created.ok).toBe(true);
    const roomCode = created.ok ? created.data!.roomCode : '';

    // Bots are already ready and Start is the host's confirmation.
    const lobby = roomStore.get(roomCode)!;
    expect(Object.values(lobby.players).filter((p) => !p.isHost && p.lobbyReady)).toHaveLength(7);
    const started = await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {});
    expect(started.ok).toBe(true);

    await waitForCondition(
      () => host.snapshots.some((s) => s.phase === 'ROLE_REVEAL'),
      'ROLE_REVEAL snapshot',
    );
    const revealSnap = host.snapshots.find((s) => s.phase === 'ROLE_REVEAL')!;
    expect(revealSnap.me.role).toBe('KILLER');
    expect(revealSnap.me.fellowKillerIds).toHaveLength(1);
    expect(collectForbiddenKeys(revealSnap)).toEqual([]);

    // Wait for all 7 bots to auto-ack ROLE_REVEAL
    await waitForCondition(() => {
      const latest = host.snapshots[host.snapshots.length - 1];
      return (
        latest !== undefined &&
        latest.phase === 'ROLE_REVEAL' &&
        latest.players.filter((p) => !p.isHost && p.roleAcked === true).length === 7
      );
    }, 'all 7 bots ack role reveal');

    // Host acks -> advances to NIGHT_START
    const ackRes = await emitAck(host.socket, CLIENT_EVENTS.ROLE_ACK, {});
    expect(ackRes.ok).toBe(true);

    await waitForCondition(
      () => host.snapshots.some((s) => s.phase === 'NIGHT_START'),
      'NIGHT_START snapshot',
    );

    // Advance NIGHT_START -> KILLER_PHASE via Host force? Use host room state directly via fast advance on timer
    const roomAfterStart = roomStore.get(roomCode)!;
    rateLimitNow += 5_000;
    // Fast-forward NIGHT_START -> KILLER_PHASE by scheduling immediate expiration via engine helper
    const { advancePhaseOnTimeout } = await import('../../packages/server/src/engine/gameEngine.js');
    timerScheduler.cancel(roomCode);
    const toKiller = advancePhaseOnTimeout(
      roomAfterStart,
      roomAfterStart.phaseVersion,
      (roomAfterStart.phaseEndsAt ?? Date.now()) + 1,
    );
    expect(toKiller.ok).toBe(true);
    if (toKiller.ok) {
      roomStore.save(toKiller.room);
      // Trigger host view update by invoking bot runner directly through a small killer select test
      const humanKillerId = toKiller.room.playerOrder.find((id) => toKiller.room.players[id]?.isHost)!;
      const nonKillerTarget = toKiller.room.playerOrder.find((id) => {
        const p = toKiller.room.players[id];
        return p?.isAlive && p.role !== 'KILLER';
      })!;

      // Wait until bots have acted or push human explicit submit through socket
      const selectRes = await emitAck(host.socket, CLIENT_EVENTS.NIGHT_KILLER_SELECT, {
        targetId: nonKillerTarget,
        signal: 'DANGEROUS',
        submit: true,
      });
      expect(selectRes.ok).toBe(true);

      await waitForCondition(
        () => host.killerGrids.some((g) => g.isLocked && g.lockedTargetId === nonKillerTarget),
        'bot Killer follows human tap and locks target unanimously',
      );
      const lockedGrid = host.killerGrids.find((g) => g.isLocked)!;
      const fellowKillerId = revealSnap.me.fellowKillerIds![0]!;
      expect(lockedGrid.selections[fellowKillerId]?.targetId).toBe(nonKillerTarget);
      expect(['POLICE_Q', 'DANGEROUS', 'TRUST_ME']).toContain(
        lockedGrid.selections[fellowKillerId]?.signal,
      );

      // Human Killer taps Yes -> bot Killer confirms and triggers 5s wind-down
      const confirmRes = await emitAck(host.socket, CLIENT_EVENTS.NIGHT_KILLER_CONFIRM, {});
      expect(confirmRes.ok).toBe(true);
      await waitForCondition(
        () => host.killerGrids.some((g) => g.allConfirmed === true),
        'bot Killer follows final Yes confirm',
      );

      // Advance KILLER_PHASE -> NIGHT_SLEEP -> DOCTOR_PHASE -> NIGHT_SLEEP -> POLICE_PHASE -> NIGHT_SLEEP -> DAY_ANNOUNCEMENT -> DISCUSSION -> VOTING
      const killerRoom = roomStore.get(roomCode)!;
      expect(killerRoom.players[humanKillerId]?.role).toBe('KILLER');
      timerScheduler.cancel(roomCode);
      const toKillerSleep = advancePhaseOnTimeout(
        killerRoom,
        killerRoom.phaseVersion,
        (killerRoom.phaseEndsAt ?? Date.now()) + 1,
      );
      expect(toKillerSleep.ok).toBe(true);
      const toDoctor = toKillerSleep.ok
        ? advancePhaseOnTimeout(
            toKillerSleep.room,
            toKillerSleep.room.phaseVersion,
            (toKillerSleep.room.phaseEndsAt ?? Date.now()) + 1,
          )
        : toKillerSleep;
      expect(toDoctor.ok).toBe(true);
      if (toDoctor.ok) {
        demoBotRunner.onRoomUpdated(toDoctor.room, (_rc, fn) => {
          const latest = roomStore.get(roomCode);
          if (!latest) return;
          const r = fn(latest, Date.now());
          if (r.ok) roomStore.save(r.room);
        });
        await waitForCondition(
          () => Object.keys(roomStore.get(roomCode)?.night?.doctorSaves ?? {}).length === 1,
          'Doctor bot saves a player',
        );

        const doctorRoom = roomStore.get(roomCode)!;
        const toDoctorSleep = advancePhaseOnTimeout(
          doctorRoom,
          doctorRoom.phaseVersion,
          (doctorRoom.phaseEndsAt ?? Date.now()) + 1,
        );
        expect(toDoctorSleep.ok).toBe(true);
        const toPolice = toDoctorSleep.ok
          ? advancePhaseOnTimeout(
              toDoctorSleep.room,
              toDoctorSleep.room.phaseVersion,
              (toDoctorSleep.room.phaseEndsAt ?? Date.now()) + 1,
            )
          : toDoctorSleep;
        expect(toPolice.ok).toBe(true);
        if (toPolice.ok) {
          demoBotRunner.onRoomUpdated(toPolice.room, (_rc, fn) => {
            const latest = roomStore.get(roomCode);
            if (!latest) return;
            const r = fn(latest, Date.now());
            if (r.ok) roomStore.save(r.room);
          });
          await waitForCondition(
            () => Object.keys(roomStore.get(roomCode)?.night?.policeChecks ?? {}).length === 1,
            'Police bot investigates a player',
          );

          const policeRoom = roomStore.get(roomCode)!;
          const toPoliceSleep = advancePhaseOnTimeout(
            policeRoom,
            policeRoom.phaseVersion,
            (policeRoom.phaseEndsAt ?? Date.now()) + 1,
          );
          expect(toPoliceSleep.ok).toBe(true);
          const toDay = toPoliceSleep.ok
            ? advancePhaseOnTimeout(
                toPoliceSleep.room,
                toPoliceSleep.room.phaseVersion,
                (toPoliceSleep.room.phaseEndsAt ?? Date.now()) + 1,
              )
            : toPoliceSleep;
          expect(toDay.ok).toBe(true);
          if (toDay.ok && toDay.room.phase === 'DAY_ANNOUNCEMENT') {
            const toDiscussion = advancePhaseOnTimeout(
              toDay.room,
              toDay.room.phaseVersion,
              (toDay.room.phaseEndsAt ?? Date.now()) + 1,
            );
            expect(toDiscussion.ok).toBe(true);
            if (toDiscussion.ok) {
              const toVoting = advancePhaseOnTimeout(
                toDiscussion.room,
                toDiscussion.room.phaseVersion,
                (toDiscussion.room.phaseEndsAt ?? Date.now()) + 1,
              );
              expect(toVoting.ok).toBe(true);
              if (toVoting.ok) {
                demoBotRunner.onRoomUpdated(toVoting.room, (_rc, fn) => {
                  const latest = roomStore.get(roomCode);
                  if (!latest) return;
                  const r = fn(latest, Date.now());
                  if (r.ok) roomStore.save(r.room);
                });
                const livingBotsCount = toVoting.room.playerOrder.filter(
                  (id) => !toVoting.room.players[id]?.isHost && toVoting.room.players[id]?.isAlive,
                ).length;
                await waitForCondition(
                  () => Object.keys(roomStore.get(roomCode)?.vote?.votes ?? {}).length === livingBotsCount,
                  'all living bots cast Day 1 votes',
                );
              }
            }
          }
        }
      }
    }
  });
});
