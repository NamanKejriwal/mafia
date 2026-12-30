import type { PlayerState, RoomState } from '@mafia/shared';

export type TimerHandle = ReturnType<typeof setTimeout>;

export interface TimerSchedulerDeps {
  readonly getRoom: (roomCode: string) => RoomState | undefined;
  readonly nowFn?: () => number;
  readonly setTimeoutFn?: (callback: () => void, ms: number) => TimerHandle;
  readonly clearTimeoutFn?: (handle: TimerHandle) => void;
}

function findHost(room: Readonly<RoomState>): PlayerState | undefined {
  for (const id of room.playerOrder) {
    const player = room.players[id];
    if (player?.isHost) {
      return player;
    }
  }
  return undefined;
}

export class TimerScheduler {
  private readonly phaseTimers = new Map<string, TimerHandle>();
  private readonly hostGraceTimers = new Map<string, TimerHandle>();
  private readonly getRoom: (roomCode: string) => RoomState | undefined;
  private readonly nowFn: () => number;
  private readonly setTimeoutFn: (callback: () => void, ms: number) => TimerHandle;
  private readonly clearTimeoutFn: (handle: TimerHandle) => void;

  constructor(deps: TimerSchedulerDeps) {
    this.getRoom = deps.getRoom;
    this.nowFn = deps.nowFn ?? Date.now;
    this.setTimeoutFn = deps.setTimeoutFn ?? ((cb, ms) => setTimeout(cb, ms));
    this.clearTimeoutFn = deps.clearTimeoutFn ?? ((handle) => clearTimeout(handle));
  }

  schedule(
    roomCode: string,
    phaseVersion: number,
    durationMs: number,
    onExpire: (room: RoomState, phaseVersion: number, nowMs: number) => void,
  ): void {
    const key = roomCode.toUpperCase();
    this.cancel(key);

    const delayMs = Math.max(0, durationMs);
    const handle = this.setTimeoutFn(() => {
      if (this.phaseTimers.get(key) === handle) {
        this.phaseTimers.delete(key);
      }
      const room = this.getRoom(key);
      if (!room || room.isPaused || room.phaseVersion !== phaseVersion) {
        return;
      }
      onExpire(room, phaseVersion, this.nowFn());
    }, delayMs);

    this.phaseTimers.set(key, handle);
  }

  cancel(roomCode: string): void {
    const key = roomCode.toUpperCase();
    const existing = this.phaseTimers.get(key);
    if (existing !== undefined) {
      this.clearTimeoutFn(existing);
      this.phaseTimers.delete(key);
    }
  }

  scheduleHostDisconnectPause(
    roomCode: string,
    delayMs: number,
    onPause: (room: RoomState, nowMs: number) => void,
  ): void {
    const key = roomCode.toUpperCase();
    this.cancelHostDisconnectPause(key);

    const clampedMs = Math.max(0, delayMs);
    const handle = this.setTimeoutFn(() => {
      if (this.hostGraceTimers.get(key) === handle) {
        this.hostGraceTimers.delete(key);
      }
      const room = this.getRoom(key);
      if (!room || room.phase === 'LOBBY' || room.phase === 'GAME_OVER') {
        return;
      }
      const host = findHost(room);
      if (!host || (host.isConnected && !host.isAway)) {
        return;
      }
      onPause(room, this.nowFn());
    }, clampedMs);

    this.hostGraceTimers.set(key, handle);
  }

  cancelHostDisconnectPause(roomCode: string): void {
    const key = roomCode.toUpperCase();
    const existing = this.hostGraceTimers.get(key);
    if (existing !== undefined) {
      this.clearTimeoutFn(existing);
      this.hostGraceTimers.delete(key);
    }
  }

  cancelRoom(roomCode: string): void {
    this.cancel(roomCode);
    this.cancelHostDisconnectPause(roomCode);
  }

  clearAll(): void {
    for (const handle of this.phaseTimers.values()) {
      this.clearTimeoutFn(handle);
    }
    this.phaseTimers.clear();
    for (const handle of this.hostGraceTimers.values()) {
      this.clearTimeoutFn(handle);
    }
    this.hostGraceTimers.clear();
  }

  hasPhaseTimer(roomCode: string): boolean {
    return this.phaseTimers.has(roomCode.toUpperCase());
  }

  hasHostGraceTimer(roomCode: string): boolean {
    return this.hostGraceTimers.has(roomCode.toUpperCase());
  }
}
