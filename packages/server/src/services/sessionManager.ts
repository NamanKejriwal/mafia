import { randomUUID } from 'node:crypto';
import {
  DEFAULT_GAME_CONFIG,
  JESTER_MIN_PLAYERS,
  sanitizeDisplayName,
  type ErrorCode,
  type PlayerState,
  type RoomState,
} from '@mafia/shared';
import type { IRoomStore } from '../store/roomStore.js';
import { applyAutoPresetIfEligible } from '../engine/gameEngine.js';
import {
  generateRoomCode,
  generateSessionToken,
  hashToken,
  normalizeDisplayName,
  verifyToken,
} from '../utils/crypto.js';

export interface SocketContext {
  readonly roomCode: string;
  readonly playerId: string;
}

export type CreateRoomResult = {
  ok: true;
  room: RoomState;
  player: PlayerState;
  sessionToken: string;
};

export type JoinRoomResult =
  | { ok: true; room: RoomState; player: PlayerState; sessionToken: string }
  | { ok: false; code: ErrorCode; message: string };

export type ReconnectResult =
  | {
      ok: true;
      room: RoomState;
      player: PlayerState;
      supersededSocketId: string | null;
      presenceChanged: boolean;
      isSameSocketAwayOnly?: boolean;
    }
  | { ok: false; code: ErrorCode; message: string };

export interface DisconnectResult {
  readonly room: RoomState;
  readonly player: PlayerState;
  readonly wasHost: boolean;
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

export class SessionManager {
  private readonly socketIndexMap = new Map<string, SocketContext>();
  private janitorTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly roomStore: IRoomStore,
    private readonly nowFn: () => number = Date.now,
  ) {}

  get socketIndex(): ReadonlyMap<string, SocketContext> {
    return this.socketIndexMap;
  }

  createRoom(displayName: string, socketId: string): CreateRoomResult {
    const now = this.nowFn();
    const roomCode = generateRoomCode({ has: (code) => this.roomStore.get(code) !== undefined });
    const playerId = randomUUID();
    const sessionToken = generateSessionToken();
    const cleanName = sanitizeDisplayName(displayName);

    const host: PlayerState = {
      id: playerId,
      displayName: cleanName,
      normalizedName: normalizeDisplayName(cleanName),
      sessionTokenHash: hashToken(sessionToken),
      isHost: true,
      isAlive: true,
      isConnected: true,
      isAway: false,
      lastSeenAt: now,
      activeSocketId: socketId,
      role: null,
      team: null,
      lobbyReady: false,
      roleAcked: false,
      eliminatedAtNight: null,
      eliminatedAtPhase: null,
    };

    const room: RoomState = {
      roomCode,
      createdAt: now,
      updatedAt: now,
      matchStartedAt: null,
      phase: 'LOBBY',
      phaseVersion: 0,
      roundNumber: 0,
      isPaused: false,
      pausedByHostDisconnect: false,
      hostDisconnectedAt: null,
      pausedRemainingMs: null,
      pausedWakeBufferRemainingMs: null,
      phaseStartedAt: null,
      wakeBufferEndsAt: null,
      phaseEndsAt: null,
      internalPhaseEndsAt: null,
      pausedInternalRemainingMs: null,
      phaseActiveElapsedMs: 0,
      phaseActiveResumedAt: null,
      nightTimingHistory: { KILLER: [], DOCTOR: [], POLICE: [] },
      config: { ...DEFAULT_GAME_CONFIG },
      hasCustomRoleCounts: false,
      players: { [playerId]: host },
      playerOrder: [playerId],
      night: null,
      vote: null,
      publicHistory: [],
      privateNightHistory: [],
      winner: null,
      gameOverSummary: null,
      lastAudioSeq: 0,
      lastAudioCue: null,
    };

    this.roomStore.create(room);
    this.bindSocket(socketId, roomCode, playerId);

    return { ok: true, room, player: host, sessionToken };
  }

  joinRoom(roomCode: string, displayName: string, socketId: string): JoinRoomResult {
    const normalizedCode = roomCode.trim().toUpperCase();
    const room = this.roomStore.get(normalizedCode);
    if (!room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Room not found or expired' };
    }
    if (room.phase !== 'LOBBY') {
      return { ok: false, code: 'GAME_ALREADY_STARTED', message: 'Game has already started' };
    }
    if (room.playerOrder.length >= room.config.maxPlayers) {
      return { ok: false, code: 'ROOM_FULL', message: 'Room is full' };
    }

    const cleanName = sanitizeDisplayName(displayName);
    const normalizedName = normalizeDisplayName(cleanName);
    for (const id of room.playerOrder) {
      const existing = room.players[id];
      if (existing && existing.normalizedName === normalizedName) {
        return {
          ok: false,
          code: 'NAME_TAKEN',
          message: 'That name is already taken in this room',
        };
      }
    }

    const now = this.nowFn();
    const playerId = randomUUID();
    const sessionToken = generateSessionToken();

    const player: PlayerState = {
      id: playerId,
      displayName: cleanName,
      normalizedName,
      sessionTokenHash: hashToken(sessionToken),
      isHost: false,
      isAlive: true,
      isConnected: true,
      isAway: false,
      lastSeenAt: now,
      activeSocketId: socketId,
      role: null,
      team: null,
      lobbyReady: true,
      roleAcked: false,
      eliminatedAtNight: null,
      eliminatedAtPhase: null,
    };

    room.players[playerId] = player;
    room.playerOrder.push(playerId);
    applyAutoPresetIfEligible(room);
    if (room.playerOrder.length >= JESTER_MIN_PLAYERS) {
      room.jesterAutoDisabledAt = null;
    }
    this.roomStore.save(room);
    this.bindSocket(socketId, room.roomCode, playerId);

    return { ok: true, room, player, sessionToken };
  }

  authenticateReconnect(
    roomCode: string,
    playerId: string,
    sessionToken: string,
    newSocketId: string,
  ): ReconnectResult {
    const normalizedCode = roomCode.trim().toUpperCase();
    const room = this.roomStore.get(normalizedCode);
    if (!room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Room not found or expired' };
    }

    const player = hasOwn(room.players, playerId) ? room.players[playerId] : undefined;
    if (!player || player.sessionTokenHash === '' || !verifyToken(sessionToken, player.sessionTokenHash)) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Invalid session credentials' };
    }

    const priorCtx = this.socketIndexMap.get(newSocketId);
    const isSameSocketResync =
      priorCtx !== undefined &&
      priorCtx.roomCode === room.roomCode &&
      priorCtx.playerId === player.id &&
      player.activeSocketId === newSocketId &&
      player.isConnected === true;

    if (isSameSocketResync) {
      const wasAway = player.isAway === true;
      const clearedHostDisconnect =
        player.isHost && (room.pausedByHostDisconnect || room.hostDisconnectedAt != null);
      player.isAway = false;
      if (clearedHostDisconnect) {
        room.pausedByHostDisconnect = false;
        room.hostDisconnectedAt = null;
      }
      player.lastSeenAt = this.nowFn();
      this.roomStore.save(room);
      return {
        ok: true,
        room,
        player,
        supersededSocketId: null,
        presenceChanged: wasAway || clearedHostDisconnect,
        isSameSocketAwayOnly: wasAway && !clearedHostDisconnect,
      };
    }

    const supersededSocketId = this.bindSocket(newSocketId, room.roomCode, player.id);
    player.isConnected = true;
    player.isAway = false;
    player.lastSeenAt = this.nowFn();
    if (player.isHost && (room.pausedByHostDisconnect || room.hostDisconnectedAt != null)) {
      room.pausedByHostDisconnect = false;
      room.hostDisconnectedAt = null;
    }
    this.roomStore.save(room);

    return { ok: true, room, player, supersededSocketId, presenceChanged: true };
  }

  bindSocket(socketId: string, roomCode: string, playerId: string): string | null {
    const normalizedCode = roomCode.trim().toUpperCase();
    const priorContext = this.socketIndexMap.get(socketId);
    if (priorContext) {
      const priorRoom = this.roomStore.get(priorContext.roomCode);
      const priorPlayer = priorRoom && hasOwn(priorRoom.players, priorContext.playerId)
        ? priorRoom.players[priorContext.playerId]
        : undefined;
      if (priorPlayer && priorPlayer.activeSocketId === socketId) {
        priorPlayer.activeSocketId = null;
        if (priorContext.roomCode !== normalizedCode || priorContext.playerId !== playerId) {
          priorPlayer.isConnected = false;
          priorPlayer.lastSeenAt = this.nowFn();
          if (priorRoom) {
            this.roomStore.save(priorRoom);
          }
        }
      }
      this.socketIndexMap.delete(socketId);
    }

    const room = this.roomStore.get(normalizedCode);
    const player = room && hasOwn(room.players, playerId) ? room.players[playerId] : undefined;
    let supersededSocketId: string | null = null;

    if (player && player.activeSocketId !== null && player.activeSocketId !== socketId) {
      supersededSocketId = player.activeSocketId;
      this.socketIndexMap.delete(supersededSocketId);
    }

    if (player) {
      player.activeSocketId = socketId;
    }

    this.socketIndexMap.set(socketId, { roomCode: normalizedCode, playerId });
    return supersededSocketId;
  }

  handleDisconnect(socketId: string): DisconnectResult | null {
    const ctx = this.socketIndexMap.get(socketId);
    if (!ctx) {
      return null;
    }
    this.socketIndexMap.delete(socketId);

    const room = this.roomStore.get(ctx.roomCode);
    if (!room || !hasOwn(room.players, ctx.playerId)) {
      return null;
    }

    const player = room.players[ctx.playerId];
    if (!player || player.activeSocketId !== socketId) {
      return null;
    }

    player.isConnected = false;
    player.activeSocketId = null;
    player.lastSeenAt = this.nowFn();
    if (player.isHost && (room.phase === 'LOBBY' || room.phase === 'GAME_OVER')) {
      room.hostDisconnectedAt = this.nowFn();
    }
    this.roomStore.save(room);

    return {
      room,
      player,
      wasHost: player.isHost,
    };
  }

  getContextBySocket(socketId: string): SocketContext | undefined {
    return this.socketIndexMap.get(socketId);
  }

  removePlayerFromRoom(roomCode: string, playerId: string): string | null {
    const normalizedCode = roomCode.trim().toUpperCase();
    const room = this.roomStore.get(normalizedCode);
    const player = room && hasOwn(room.players, playerId) ? room.players[playerId] : undefined;
    let removedSocketId: string | null = null;
    for (const [socketId, ctx] of this.socketIndexMap.entries()) {
      if (ctx.roomCode === normalizedCode && ctx.playerId === playerId) {
        this.socketIndexMap.delete(socketId);
        removedSocketId = socketId;
        break;
      }
    }
    if (player && (player.activeSocketId !== null || player.isConnected)) {
      player.activeSocketId = null;
      player.isConnected = false;
      player.lobbyReady = false;
      player.lastSeenAt = this.nowFn();
      if (room) {
        this.roomStore.save(room);
      }
    }
    return removedSocketId;
  }

  startJanitor(
    intervalMs: number,
    ttlMs: number,
    onEvict?: (room: RoomState, evictedSocketIds: string[]) => void,
    emptyRoomTtlMs?: number,
    onSweep?: () => void,
  ): void {
    this.stopJanitor();
    this.janitorTimer = setInterval(() => {
      this.runJanitorSweep(ttlMs, onEvict, emptyRoomTtlMs, onSweep);
    }, intervalMs);
    this.janitorTimer.unref?.();
  }

  stopJanitor(): void {
    if (this.janitorTimer !== null) {
      clearInterval(this.janitorTimer);
      this.janitorTimer = null;
    }
  }

  private runJanitorSweep(
    ttlMs: number,
    onEvict?: (room: RoomState, evictedSocketIds: string[]) => void,
    emptyRoomTtlMs?: number,
    onSweep?: () => void,
  ): void {
    onSweep?.();
    const nowMs = this.nowFn();
    const minTtlMs =
      emptyRoomTtlMs !== undefined ? Math.min(ttlMs, emptyRoomTtlMs) : ttlMs;
    const candidates = this.roomStore.listExpired(nowMs, minTtlMs);
    const expired = candidates.filter((room) => {
      const ageMs = nowMs - room.updatedAt;
      if (ageMs > ttlMs) {
        return true;
      }
      if (
        emptyRoomTtlMs !== undefined &&
        ageMs > emptyRoomTtlMs &&
        (room.phase === 'LOBBY' || room.phase === 'GAME_OVER')
      ) {
        const hasConnectedHuman = room.playerOrder.some((id) => {
          const p = room.players[id];
          return p !== undefined && !p.isBot && p.isConnected;
        });
        return !hasConnectedHuman;
      }
      return false;
    });
    if (expired.length === 0) {
      return;
    }

    const expiredCodes = new Set<string>();
    const evictedByRoom = new Map<string, string[]>();
    for (const room of expired) {
      expiredCodes.add(room.roomCode);
      evictedByRoom.set(room.roomCode, []);
    }

    for (const [socketId, ctx] of this.socketIndexMap.entries()) {
      if (expiredCodes.has(ctx.roomCode)) {
        this.socketIndexMap.delete(socketId);
        evictedByRoom.get(ctx.roomCode)?.push(socketId);
      }
    }

    for (const room of expired) {
      this.roomStore.delete(room.roomCode);
      onEvict?.(room, evictedByRoom.get(room.roomCode) ?? []);
    }
  }
}
