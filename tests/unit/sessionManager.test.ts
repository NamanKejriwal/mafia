import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, SESSION_TOKEN_LENGTH } from '@mafia/shared';
import { SessionManager } from '../../packages/server/src/services/sessionManager.js';
import { InMemoryRoomStore } from '../../packages/server/src/store/inMemoryRoomStore.js';

describe('SessionManager', () => {
  let now: number;
  let store: InMemoryRoomStore;
  let manager: SessionManager;

  beforeEach(() => {
    vi.useFakeTimers();
    now = 1_700_000_000_000;
    vi.setSystemTime(now);
    store = new InMemoryRoomStore(() => now);
    manager = new SessionManager(store, () => now);
  });

  afterEach(() => {
    manager.stopJanitor();
    vi.useRealTimers();
  });

  it('createRoom generates unambiguous code, Host player, hashed 192-bit token, and indexes socket', () => {
    const res = manager.createRoom('  Aarav  ', 'sock-host');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const alphabetSet = new Set(ROOM_CODE_ALPHABET.split(''));
    expect(res.room.roomCode).toHaveLength(ROOM_CODE_LENGTH);
    for (const ch of res.room.roomCode) {
      expect(alphabetSet.has(ch)).toBe(true);
    }
    expect(res.sessionToken).toHaveLength(SESSION_TOKEN_LENGTH);
    expect(res.player.isHost).toBe(true);
    expect(res.player.isAlive).toBe(true);
    expect(res.player.isConnected).toBe(true);
    expect(res.player.displayName).toBe('Aarav');
    expect(res.player.normalizedName).toBe('aarav');
    expect(res.player.activeSocketId).toBe('sock-host');
    expect(res.player.sessionTokenHash).not.toBe(res.sessionToken);
    expect(res.player.sessionTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(store.get(res.room.roomCode)).toBe(res.room);
    expect(manager.getContextBySocket('sock-host')).toEqual({
      roomCode: res.room.roomCode,
      playerId: res.player.id,
    });
    expect(manager.socketIndex.size).toBe(1);
  });

  it('joinRoom handles missing room, case-insensitive lookup, GAME_ALREADY_STARTED, NAME_TAKEN, and ROOM_FULL (20 cap)', () => {
    const created = manager.createRoom('Host', 'sock-1');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const code = created.room.roomCode;

    // Missing room
    expect(manager.joinRoom('ZZZZZ', 'Alice', 'sock-x')).toMatchObject({
      ok: false,
      code: 'ROOM_NOT_FOUND',
    });

    // Case-insensitive duplicate name
    expect(manager.joinRoom(code.toLowerCase(), 'hOsT', 'sock-dup')).toMatchObject({
      ok: false,
      code: 'NAME_TAKEN',
    });

    // Fill room to maxPlayers = 20
    for (let i = 2; i <= 20; i++) {
      const joined = manager.joinRoom(code.toLowerCase(), `Player${i}`, `sock-${i}`);
      expect(joined.ok).toBe(true);
      if (joined.ok) {
        expect(joined.player.isHost).toBe(false);
        expect(joined.player.activeSocketId).toBe(`sock-${i}`);
      }
    }
    expect(created.room.playerOrder).toHaveLength(20);

    // 21st player rejected with ROOM_FULL
    expect(manager.joinRoom(code, 'Player21', 'sock-21')).toMatchObject({
      ok: false,
      code: 'ROOM_FULL',
    });

    // Non-LOBBY phase rejected with GAME_ALREADY_STARTED
    created.room.phase = 'ROLE_REVEAL';
    expect(manager.joinRoom(code, 'Late', 'sock-late')).toMatchObject({
      ok: false,
      code: 'GAME_ALREADY_STARTED',
    });
  });

  it('authenticateReconnect validates token, rejects kicked blank hash, and supersedes old socket', () => {
    const created = manager.createRoom('Host', 'sock-1');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const joined = manager.joinRoom(created.room.roomCode, 'Priya', 'sock-2');
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const code = created.room.roomCode;

    // Missing room
    expect(manager.authenticateReconnect('ZZZZZ', joined.player.id, joined.sessionToken, 'sock-9')).toMatchObject({
      ok: false,
      code: 'ROOM_NOT_FOUND',
    });

    // Unknown player
    expect(
      manager.authenticateReconnect(code, '00000000-0000-4000-8000-000000000999', joined.sessionToken, 'sock-9'),
    ).toMatchObject({
      ok: false,
      code: 'UNAUTHORIZED',
    });

    // Wrong token
    expect(manager.authenticateReconnect(code, joined.player.id, 'wrong-token'.padEnd(32, 'x'), 'sock-9')).toMatchObject({
      ok: false,
      code: 'UNAUTHORIZED',
    });

    // Valid reconnect supersedes sock-2
    now += 5_000;
    const reconnected = manager.authenticateReconnect(code.toLowerCase(), joined.player.id, joined.sessionToken, 'sock-2b');
    expect(reconnected.ok).toBe(true);
    if (!reconnected.ok) return;
    expect(reconnected.supersededSocketId).toBe('sock-2');
    expect(reconnected.presenceChanged).toBe(true);
    expect(reconnected.player.activeSocketId).toBe('sock-2b');
    expect(reconnected.player.isConnected).toBe(true);
    expect(manager.getContextBySocket('sock-2')).toBeUndefined();
    expect(manager.getContextBySocket('sock-2b')).toEqual({
      roomCode: code,
      playerId: joined.player.id,
    });

    // Same-socket foreground resync reports presenceChanged: false
    now += 1_000;
    const resync = manager.authenticateReconnect(code, joined.player.id, joined.sessionToken, 'sock-2b');
    expect(resync.ok).toBe(true);
    if (!resync.ok) return;
    expect(resync.supersededSocketId).toBeNull();
    expect(resync.presenceChanged).toBe(false);
    expect(resync.player.lastSeenAt).toBe(now);

    // Offline player reconnecting on a new socket reports presenceChanged: true
    manager.handleDisconnect('sock-2b');
    const offlineReconnect = manager.authenticateReconnect(code, joined.player.id, joined.sessionToken, 'sock-2d');
    expect(offlineReconnect.ok).toBe(true);
    if (!offlineReconnect.ok) return;
    expect(offlineReconnect.supersededSocketId).toBeNull();
    expect(offlineReconnect.presenceChanged).toBe(true);

    // Blanked sessionTokenHash (kicked player) is rejected
    joined.player.sessionTokenHash = '';
    expect(manager.authenticateReconnect(code, joined.player.id, joined.sessionToken, 'sock-2c')).toMatchObject({
      ok: false,
      code: 'UNAUTHORIZED',
    });
  });

  it('handleDisconnect marks player offline and ignores superseded sockets', () => {
    const created = manager.createRoom('Host', 'sock-1');
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const code = created.room.roomCode;
    const reconnected = manager.authenticateReconnect(code, created.player.id, created.sessionToken, 'sock-1b');
    expect(reconnected.ok).toBe(true);

    // Disconnecting stale superseded socket is ignored
    expect(manager.handleDisconnect('sock-1')).toBeNull();
    expect(created.player.isConnected).toBe(true);
    expect(created.player.activeSocketId).toBe('sock-1b');

    // Disconnecting current socket marks Host offline
    now += 1_000;
    const disc = manager.handleDisconnect('sock-1b');
    expect(disc).not.toBeNull();
    expect(disc?.wasHost).toBe(true);
    expect(disc?.player.isConnected).toBe(false);
    expect(disc?.player.activeSocketId).toBeNull();
    expect(disc?.player.lastSeenAt).toBe(now);
    expect(manager.getContextBySocket('sock-1b')).toBeUndefined();
  });

  it('bindSocket unbinds prior socket and marks prior player offline when switching player/room', () => {
    const created = manager.createRoom('Host', 'sock-1');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const joined = manager.joinRoom(created.room.roomCode, 'Bob', 'sock-2');
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    now += 2_000;
    const superseded = manager.bindSocket('sock-2', created.room.roomCode, created.player.id);
    expect(superseded).toBe('sock-1');
    expect(joined.player.activeSocketId).toBeNull();
    expect(joined.player.isConnected).toBe(false);
    expect(joined.player.lastSeenAt).toBe(now);
    expect(manager.getContextBySocket('sock-1')).toBeUndefined();
    expect(manager.getContextBySocket('sock-2')).toEqual({
      roomCode: created.room.roomCode,
      playerId: created.player.id,
    });
  });

  it('removePlayerFromRoom clears socketIndex and defensively marks existing player offline', () => {
    const created = manager.createRoom('Host', 'sock-1');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const joined = manager.joinRoom(created.room.roomCode, 'KickMe', 'sock-kick');
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    const stay = manager.joinRoom(created.room.roomCode, 'StillHere', 'sock-stay');
    expect(stay.ok).toBe(true);
    if (!stay.ok) return;

    // Simulate gameEngine.kickPlayer deleting player in LOBBY
    delete created.room.players[joined.player.id];
    const removedSocket = manager.removePlayerFromRoom(created.room.roomCode, joined.player.id);
    expect(removedSocket).toBe('sock-kick');
    expect(manager.getContextBySocket('sock-kick')).toBeUndefined();

    // Defensive cleanup when player still exists in roomStore
    const removedStay = manager.removePlayerFromRoom(created.room.roomCode, stay.player.id);
    expect(removedStay).toBe('sock-stay');
    expect(stay.player.activeSocketId).toBeNull();
    expect(stay.player.isConnected).toBe(false);

    // Missing entry returns null
    expect(manager.removePlayerFromRoom(created.room.roomCode, joined.player.id)).toBeNull();
  });

  it('janitor evicts idle rooms, cleans socketIndex, calls onEvict, and stops cleanly', () => {
    const oldRoom = manager.createRoom('OldHost', 'sock-old');
    expect(oldRoom.ok).toBe(true);
    if (!oldRoom.ok) return;

    now += 50_000;
    vi.setSystemTime(now);
    const freshRoom = manager.createRoom('FreshHost', 'sock-fresh');
    expect(freshRoom.ok).toBe(true);
    if (!freshRoom.ok) return;

    const evicted: Array<{ code: string; sockets: string[] }> = [];
    manager.startJanitor(10_000, 55_000, (room, socketIds) => {
      evicted.push({ code: room.roomCode, sockets: socketIds });
    });

    // Advance 10s: oldRoom idle = 60s (> 55s), freshRoom idle = 10s
    now += 10_000;
    vi.advanceTimersByTime(10_000);

    expect(evicted).toEqual([{ code: oldRoom.room.roomCode, sockets: ['sock-old'] }]);
    expect(store.get(oldRoom.room.roomCode)).toBeUndefined();
    expect(store.get(freshRoom.room.roomCode)).toBeDefined();
    expect(manager.getContextBySocket('sock-old')).toBeUndefined();
    expect(manager.getContextBySocket('sock-fresh')).toEqual({
      roomCode: freshRoom.room.roomCode,
      playerId: freshRoom.player.id,
    });

    // Stop janitor so freshRoom is NOT evicted later
    manager.stopJanitor();
    now += 100_000;
    vi.advanceTimersByTime(100_000);
    expect(store.get(freshRoom.room.roomCode)).toBeDefined();
  });

  it('PERF-009: janitor sweeps multiple expired rooms in a single pass while preserving callback order and active rooms', () => {
    const r1 = manager.createRoom('Host1', 's1-a');
    manager.joinRoom(r1.room.roomCode, 'Guest1', 's1-b');
    const r2 = manager.createRoom('Host2', 's2-a');
    manager.joinRoom(r2.room.roomCode, 'Guest2', 's2-b');

    now += 50_000;
    vi.setSystemTime(now);
    const active = manager.createRoom('ActiveHost', 's-active');

    const evicted: Array<{ code: string; sockets: string[] }> = [];
    manager.startJanitor(10_000, 55_000, (room, sockets) => {
      evicted.push({ code: room.roomCode, sockets });
    });

    now += 10_000;
    vi.advanceTimersByTime(10_000);

    expect(evicted).toEqual([
      { code: r1.room.roomCode, sockets: ['s1-a', 's1-b'] },
      { code: r2.room.roomCode, sockets: ['s2-a', 's2-b'] },
    ]);
    expect(store.get(r1.room.roomCode)).toBeUndefined();
    expect(store.get(r2.room.roomCode)).toBeUndefined();
    expect(store.get(active.room.roomCode)).toBeDefined();
    expect(manager.socketIndex.size).toBe(1);
    expect(manager.getContextBySocket('s-active')).toEqual({
      roomCode: active.room.roomCode,
      playerId: active.player.id,
    });
  });
});
