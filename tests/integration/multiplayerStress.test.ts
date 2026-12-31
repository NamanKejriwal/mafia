import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type AckResponse,
  type ClientGameSnapshot,
  type RoomSessionData,
} from '@mafia/shared';
import { buildServer, type BuiltServer } from '../../packages/server/src/app.js';
import { loadConfig } from '../../packages/server/src/config.js';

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
    const t = setTimeout(() => reject(new Error(`Timeout waiting for ack of ${event}`)), timeoutMs);
    socket.emit(event, payload, (res: AckResponse<T>) => {
      clearTimeout(t);
      resolve(res);
    });
  });
}

async function waitForCondition(fn: () => boolean, desc: string, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await delay(10);
  }
  throw new Error(`Timed out waiting for: ${desc}`);
}

describe('Repeatable Multiplayer Stress Tests', () => {
  const servers: BuiltServer[] = [];
  const sockets: ClientSocket[] = [];

  afterEach(async () => {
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

  async function startTestServer() {
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const server = await buildServer({ config, clientDistDir: '/nonexistent-client-dist' });
    servers.push(server);
    await server.app.listen({ host: '127.0.0.1', port: 0 });
    const addr = server.app.server.address() as AddressInfo;
    return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
  }

  async function connectClient(baseUrl: string) {
    const socket = ioClient(baseUrl, {
      transports: ['websocket'],
      autoConnect: true,
      reconnection: false,
    });
    sockets.push(socket);
    const client = {
      socket,
      snapshots: [] as ClientGameSnapshot[],
      lastSnapshot: null as ClientGameSnapshot | null,
    };
    socket.on(SERVER_EVENTS.STATE_SNAPSHOT, (snap: ClientGameSnapshot) => {
      client.snapshots.push(snap);
      client.lastSnapshot = snap;
    });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('connect timeout')), 3_000);
      socket.once('connect', () => {
        clearTimeout(t);
        resolve();
      });
      socket.once('connect_error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
    return client;
  }

  it('handles 20 simultaneous players, rejects 21st with ROOM_FULL, and coalesces 19 simultaneous disconnects', async () => {
    const { server, baseUrl } = await startTestServer();
    const host = await connectClient(baseUrl);
    const created = await emitAck<RoomSessionData>(host.socket, CLIENT_EVENTS.ROOM_CREATE, {
      displayName: 'Host',
    });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.data) throw new Error('room:create failed');
    const roomCode = created.data.roomCode;

    const guests = await Promise.all(Array.from({ length: 19 }, () => connectClient(baseUrl)));
    const joinAcks = await Promise.all(
      guests.map((g, i) =>
        emitAck<RoomSessionData>(g.socket, CLIENT_EVENTS.ROOM_JOIN, {
          roomCode,
          displayName: `Player${i + 2}`,
        }),
      ),
    );
    expect(joinAcks.every((a) => a.ok)).toBe(true);

    const overflow = await connectClient(baseUrl);
    const overflowAck = await emitAck(overflow.socket, CLIENT_EVENTS.ROOM_JOIN, {
      roomCode,
      displayName: 'Player21',
    });
    expect(overflowAck.ok).toBe(false);
    if (!overflowAck.ok) expect(overflowAck.code).toBe('ROOM_FULL');
    overflow.socket.disconnect();

    await waitForCondition(
      () => host.lastSnapshot?.players.length === 20,
      'host sees all 20 players',
    );
    // Coalescing must cut the join wave dramatically below 19 individual snapshots
    expect(host.snapshots.length).toBeLessThan(10);

    host.snapshots.length = 0;
    for (const g of guests) {
      g.socket.disconnect();
    }
    await delay(150);

    expect(host.snapshots.length).toBeGreaterThanOrEqual(1);
    expect(host.snapshots.length).toBeLessThanOrEqual(3);
    expect(host.lastSnapshot!.players.filter((p) => p.isConnected)).toHaveLength(1);
    expect(server.sessionManager.socketIndex.size).toBe(1);
  });

  it('runs 10 concurrent 4-player rooms through simultaneous role:ack bursts with clean teardown', async () => {
    const { server, baseUrl } = await startTestServer();
    const allClients: Array<Awaited<ReturnType<typeof connectClient>>> = [];

    for (let r = 0; r < 10; r++) {
      const host = await connectClient(baseUrl);
      allClients.push(host);
      const created = await emitAck<RoomSessionData>(host.socket, CLIENT_EVENTS.ROOM_CREATE, {
        displayName: `H${r}`,
      });
      expect(created.ok).toBe(true);
      if (!created.ok || !created.data) throw new Error('room:create failed');
      const roomCode = created.data.roomCode;

      const guests = await Promise.all(Array.from({ length: 3 }, () => connectClient(baseUrl)));
      allClients.push(...guests);
      const joinAcks = await Promise.all(
        guests.map((g, i) =>
          emitAck<RoomSessionData>(g.socket, CLIENT_EVENTS.ROOM_JOIN, {
            roomCode,
            displayName: `G${r}_${i}`,
          }),
        ),
      );
      expect(joinAcks.every((a) => a.ok)).toBe(true);
      expect((await emitAck(host.socket, CLIENT_EVENTS.ROOM_START, {})).ok).toBe(true);
    }

    expect(server.roomStore.count()).toBe(10);
    await waitForCondition(
      () => allClients.every((c) => c.lastSnapshot?.phase === 'ROLE_REVEAL'),
      'all 40 clients in ROLE_REVEAL',
    );

    const roleAcks = await Promise.all(
      allClients.map((c) => emitAck(c.socket, CLIENT_EVENTS.ROLE_ACK, {})),
    );
    expect(roleAcks.every((a) => a.ok)).toBe(true);

    await waitForCondition(
      () => allClients.every((c) => c.lastSnapshot?.phase === 'NIGHT_START'),
      'all 40 clients transitioned to NIGHT_START',
    );

    for (const c of allClients) c.socket.disconnect();
    await delay(100);
    expect(server.sessionManager.socketIndex.size).toBe(0);
  });
});
