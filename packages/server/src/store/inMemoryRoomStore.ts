import type { RoomState } from '@mafia/shared';
import type { IRoomStore } from './roomStore.js';

export class InMemoryRoomStore implements IRoomStore {
  private readonly rooms = new Map<string, RoomState>();

  constructor(private readonly nowFn: () => number = Date.now) {}

  create(room: RoomState): void {
    const key = room.roomCode.toUpperCase();
    if (this.rooms.has(key)) {
      throw new Error(`Room ${key} already exists`);
    }
    room.roomCode = key;
    this.rooms.set(key, room);
  }

  get(roomCode: string): RoomState | undefined {
    return this.rooms.get(roomCode.toUpperCase());
  }

  save(room: RoomState): void {
    const key = room.roomCode.toUpperCase();
    room.roomCode = key;
    room.updatedAt = this.nowFn();
    this.rooms.set(key, room);
  }

  delete(roomCode: string): boolean {
    return this.rooms.delete(roomCode.toUpperCase());
  }

  listExpired(nowMs: number, ttlMs: number): RoomState[] {
    const expired: RoomState[] = [];
    for (const room of this.rooms.values()) {
      if (nowMs - room.updatedAt > ttlMs) {
        expired.push(room);
      }
    }
    return expired;
  }

  count(): number {
    return this.rooms.size;
  }
}
