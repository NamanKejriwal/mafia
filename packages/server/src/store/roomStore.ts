import type { RoomState } from '@mafia/shared';

export interface IRoomStore {
  create(room: RoomState): void;
  get(roomCode: string): RoomState | undefined;
  save(room: RoomState): void;
  delete(roomCode: string): boolean;
  listExpired(nowMs: number, ttlMs: number): RoomState[];
  count(): number;
}
