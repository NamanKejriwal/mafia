import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomState } from '@mafia/shared';
import { TimerScheduler } from '../../packages/server/src/services/timerScheduler.js';
import { makeLobbyRoom, makeNightRoom } from '../fixtures/roomFixtures.js';

describe('TimerScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('invokes onExpire when duration elapses and room matches phaseVersion', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    const rooms = new Map<string, RoomState>([[room.roomCode, room]]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const onExpire = vi.fn();

    scheduler.schedule(room.roomCode, room.phaseVersion, 5_000, onExpire);
    expect(scheduler.hasPhaseTimer(room.roomCode)).toBe(true);

    vi.advanceTimersByTime(4_999);
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(onExpire).toHaveBeenCalledWith(room, room.phaseVersion, 1_700_000_005_000);
    expect(scheduler.hasPhaseTimer(room.roomCode)).toBe(false);
  });

  it('no-ops when phaseVersion is stale', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    const rooms = new Map<string, RoomState>([[room.roomCode, room]]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const onExpire = vi.fn();

    scheduler.schedule(room.roomCode, room.phaseVersion, 1_000, onExpire);
    room.phaseVersion += 1;

    vi.advanceTimersByTime(1_000);
    expect(onExpire).not.toHaveBeenCalled();
    expect(scheduler.hasPhaseTimer(room.roomCode)).toBe(false);
  });

  it('no-ops when room is paused or deleted', () => {
    const pausedRoom = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    const deletedRoom = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'DOCTOR_PHASE');
    deletedRoom.roomCode = 'DEL23';
    const rooms = new Map<string, RoomState>([
      [pausedRoom.roomCode, pausedRoom],
      [deletedRoom.roomCode, deletedRoom],
    ]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const onExpirePaused = vi.fn();
    const onExpireDeleted = vi.fn();

    scheduler.schedule(pausedRoom.roomCode, pausedRoom.phaseVersion, 1_000, onExpirePaused);
    scheduler.schedule(deletedRoom.roomCode, deletedRoom.phaseVersion, 1_000, onExpireDeleted);

    pausedRoom.isPaused = true;
    rooms.delete(deletedRoom.roomCode);

    vi.advanceTimersByTime(1_000);
    expect(onExpirePaused).not.toHaveBeenCalled();
    expect(onExpireDeleted).not.toHaveBeenCalled();
  });

  it('cancels previous handle when rescheduling same roomCode (case-insensitive)', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    const rooms = new Map<string, RoomState>([[room.roomCode, room]]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const first = vi.fn();
    const second = vi.fn();

    scheduler.schedule(room.roomCode.toLowerCase(), room.phaseVersion, 1_000, first);
    scheduler.schedule(room.roomCode, room.phaseVersion, 3_000, second);

    vi.advanceTimersByTime(1_000);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2_000);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('does not clobber a follow-up timer scheduled inside onExpire', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    const rooms = new Map<string, RoomState>([[room.roomCode, room]]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const followUp = vi.fn();

    scheduler.schedule(room.roomCode, room.phaseVersion, 1_000, (expiredRoom) => {
      expiredRoom.phaseVersion += 1;
      scheduler.schedule(expiredRoom.roomCode, expiredRoom.phaseVersion, 2_000, followUp);
    });

    vi.advanceTimersByTime(1_000);
    expect(scheduler.hasPhaseTimer(room.roomCode)).toBe(true);

    vi.advanceTimersByTime(2_000);
    expect(followUp).toHaveBeenCalledTimes(1);
    expect(scheduler.hasPhaseTimer(room.roomCode)).toBe(false);
  });

  it('cancel prevents phase timer from firing', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    const rooms = new Map<string, RoomState>([[room.roomCode, room]]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const onExpire = vi.fn();

    scheduler.schedule(room.roomCode, room.phaseVersion, 1_000, onExpire);
    scheduler.cancel(room.roomCode.toLowerCase());
    expect(scheduler.hasPhaseTimer(room.roomCode)).toBe(false);

    vi.advanceTimersByTime(2_000);
    expect(onExpire).not.toHaveBeenCalled();
  });

  it('cancels Host disconnect auto-pause when Host reconnects at 9.5s', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE', {
      disconnectedIndices: [0],
    });
    const rooms = new Map<string, RoomState>([[room.roomCode, room]]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const onPause = vi.fn();

    scheduler.scheduleHostDisconnectPause(room.roomCode, 10_000, onPause);
    expect(scheduler.hasHostGraceTimer(room.roomCode)).toBe(true);

    vi.advanceTimersByTime(9_500);
    scheduler.cancelHostDisconnectPause(room.roomCode.toLowerCase());
    expect(scheduler.hasHostGraceTimer(room.roomCode)).toBe(false);

    vi.advanceTimersByTime(1_000);
    expect(onPause).not.toHaveBeenCalled();
  });

  it('triggers Host disconnect auto-pause when Host remains offline past 10s', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE', {
      disconnectedIndices: [0],
    });
    const rooms = new Map<string, RoomState>([[room.roomCode, room]]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const onPause = vi.fn();

    scheduler.scheduleHostDisconnectPause(room.roomCode, 10_000, onPause);
    vi.advanceTimersByTime(9_999);
    expect(onPause).not.toHaveBeenCalled();

    vi.advanceTimersByTime(101);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onPause).toHaveBeenCalledWith(room, 1_700_000_010_000);
    expect(scheduler.hasHostGraceTimer(room.roomCode)).toBe(false);
  });

  it('host disconnect auto-pause no-ops in LOBBY, GAME_OVER, missing room, or when Host reconnected', () => {
    const lobby = makeLobbyRoom(4);
    lobby.roomCode = 'LOBB2';
    const gameOver = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE', {
      disconnectedIndices: [0],
    });
    gameOver.roomCode = 'OVER2';
    gameOver.phase = 'GAME_OVER';
    const onlineHost = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    onlineHost.roomCode = 'ONLN2';

    const rooms = new Map<string, RoomState>([
      [lobby.roomCode, lobby],
      [gameOver.roomCode, gameOver],
      [onlineHost.roomCode, onlineHost],
    ]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const onPause = vi.fn();

    scheduler.scheduleHostDisconnectPause(lobby.roomCode, 1_000, onPause);
    scheduler.scheduleHostDisconnectPause(gameOver.roomCode, 1_000, onPause);
    scheduler.scheduleHostDisconnectPause(onlineHost.roomCode, 1_000, onPause);
    scheduler.scheduleHostDisconnectPause('MISSING', 1_000, onPause);

    vi.advanceTimersByTime(1_000);
    expect(onPause).not.toHaveBeenCalled();
  });

  it('cancelRoom and clearAll clean up both phase and host-grace timers', () => {
    const roomA = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE', {
      disconnectedIndices: [0],
    });
    roomA.roomCode = 'AAAA2';
    const roomB = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE', {
      disconnectedIndices: [0],
    });
    roomB.roomCode = 'BBBB2';

    const rooms = new Map<string, RoomState>([
      [roomA.roomCode, roomA],
      [roomB.roomCode, roomB],
    ]);
    const scheduler = new TimerScheduler({ getRoom: (code) => rooms.get(code) });
    const cb = vi.fn();

    scheduler.schedule(roomA.roomCode, roomA.phaseVersion, 1_000, cb);
    scheduler.scheduleHostDisconnectPause(roomA.roomCode, 1_000, cb);
    scheduler.schedule(roomB.roomCode, roomB.phaseVersion, 1_000, cb);
    scheduler.scheduleHostDisconnectPause(roomB.roomCode, 1_000, cb);

    scheduler.cancelRoom(roomA.roomCode);
    expect(scheduler.hasPhaseTimer(roomA.roomCode)).toBe(false);
    expect(scheduler.hasHostGraceTimer(roomA.roomCode)).toBe(false);
    expect(scheduler.hasPhaseTimer(roomB.roomCode)).toBe(true);
    expect(scheduler.hasHostGraceTimer(roomB.roomCode)).toBe(true);

    scheduler.clearAll();
    expect(scheduler.hasPhaseTimer(roomB.roomCode)).toBe(false);
    expect(scheduler.hasHostGraceTimer(roomB.roomCode)).toBe(false);

    vi.advanceTimersByTime(5_000);
    expect(cb).not.toHaveBeenCalled();
  });

  it('supports injectable clock and timer hooks deterministically', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    const rooms = new Map<string, RoomState>([[room.roomCode, room]]);
    let now = 500;
    const scheduled: Array<{ fn: () => void; ms: number; handle: ReturnType<typeof setTimeout> }> = [];
    const cleared: Array<ReturnType<typeof setTimeout>> = [];
    let nextId = 1;

    const scheduler = new TimerScheduler({
      getRoom: (code) => rooms.get(code),
      nowFn: () => now,
      setTimeoutFn: (fn, ms) => {
        const handle = nextId++ as unknown as ReturnType<typeof setTimeout>;
        scheduled.push({ fn, ms, handle });
        return handle;
      },
      clearTimeoutFn: (handle) => {
        cleared.push(handle);
      },
    });

    const onExpire = vi.fn();
    scheduler.schedule(room.roomCode, room.phaseVersion, -200, onExpire);
    expect(scheduled[0]?.ms).toBe(0);

    scheduler.schedule(room.roomCode, room.phaseVersion, 2_500, onExpire);
    expect(cleared).toContain(scheduled[0]?.handle);
    expect(scheduled[1]?.ms).toBe(2_500);

    now = 3_000;
    scheduled[1]?.fn();
    expect(onExpire).toHaveBeenCalledWith(room, room.phaseVersion, 3_000);
  });
});
