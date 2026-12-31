import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import { Server, type ServerOptions, type Socket } from 'socket.io';
import type { z } from 'zod';
import {
  CLIENT_EVENTS,
  DEFAULT_HOST_AWAY_PAUSE_MS,
  PROGRESS_COALESCE_MS,
  SERVER_EVENTS,
  SNAPSHOT_COALESCE_MS,
  WS_MAX_BUFFER_BYTES,
  clientPresenceSchema,
  emptyPayloadSchema,
  killerSelectSchema,
  roomConfigUpdateSchema,
  roomReadySchema,
  roomCreateDemoSchema,
  roomCreateSchema,
  roomJoinSchema,
  roomKickSchema,
  roomReconnectSchema,
  targetIdSchema,
  voteConfirmSchema,
  type AckResponse,
  type ClientToServerEvents,
  type ErrorCode,
  type RoomSessionData,
  type RoomState,
  type ServerToClientEvents,
} from '@mafia/shared';
import type { ServerConfig } from '../config.js';
import {
  ackRole,
  advancePhaseOnTimeout,
  claimHost,
  doctorConfirm,
  endDiscussionEarly,
  endGame,
  forceAdvance,
  kickPlayer,
  killerConfirm,
  killerSelect,
  leaveRoom,
  pauseGame,
  playAgain,
  policeConfirm,
  restartToLobby,
  resumeGame,
  setPlayerPresence,
  startGame,
  setLobbyReady,
  updateConfig,
  voteConfirm,
  type EngineEffects,
  type EngineResult,
} from '../engine/gameEngine.js';
import {
  projectKillerGrid,
  projectPoliceResult,
  projectRoomForPlayer,
  projectStateProgress,
} from '../projection/stateProjector.js';
import type { AudioCueDispatcher } from '../services/audioCueDispatcher.js';
import { DemoBotRunner, verifyDemoCredentials } from '../services/demoBotRunner.js';
import type { SessionManager, SocketContext } from '../services/sessionManager.js';
import type { TimerScheduler } from '../services/timerScheduler.js';
import type { IRoomStore } from '../store/roomStore.js';
import type { RateLimitBucket, RateLimiter } from './rateLimiter.js';

export type MafiaServer = Server<ClientToServerEvents, ServerToClientEvents>;
export type MafiaSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

export interface GatewayLogger {
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

export interface SocketGatewayDeps {
  readonly config: ServerConfig;
  readonly roomStore: IRoomStore;
  readonly sessionManager: SessionManager;
  readonly timerScheduler: TimerScheduler;
  readonly audioCueDispatcher: AudioCueDispatcher;
  readonly demoBotRunner?: DemoBotRunner;
  readonly rateLimiter: RateLimiter;
  readonly logger?: GatewayLogger;
  readonly nowFn?: () => number;
  readonly progressCoalesceMs?: number;
  readonly snapshotCoalesceMs?: number;
}

export interface SocketGatewayHandle {
  readonly io: MafiaServer;
  handleRoomEvicted(room: RoomState, evictedSocketIds: readonly string[]): void;
  close(): Promise<void>;
}

export function roomChannel(roomCode: string): string {
  return `room:${roomCode.toUpperCase()}`;
}

export function killersChannel(roomCode: string): string {
  return `room:${roomCode.toUpperCase()}:killers`;
}

const NIGHT_PHASES = new Set<RoomState['phase']>([
  'NIGHT_START',
  'NIGHT_SLEEP',
  'KILLER_PHASE',
  'DOCTOR_PHASE',
  'POLICE_PHASE',
  'NIGHT_RESOLUTION',
]);

function isActiveGamePhase(phase: RoomState['phase']): boolean {
  return phase !== 'LOBBY' && phase !== 'GAME_OVER';
}

export function attachSocketGateway(
  httpServer: HttpServer | HttpsServer,
  deps: SocketGatewayDeps,
): SocketGatewayHandle {
  const {
    config,
    roomStore,
    sessionManager,
    timerScheduler,
    audioCueDispatcher,
    rateLimiter,
    logger,
  } = deps;
  const nowFn = deps.nowFn ?? Date.now;
  const progressCoalesceMs = deps.progressCoalesceMs ?? PROGRESS_COALESCE_MS;
  const snapshotCoalesceMs = deps.snapshotCoalesceMs ?? SNAPSHOT_COALESCE_MS;
  const progressTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const snapshotTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const snapshotExcludedPlayers = new Map<string, Set<string>>();
  const demoBotRunner = deps.demoBotRunner ?? new DemoBotRunner({ nowFn });

  const serverOptions: Partial<ServerOptions> = {
    transports: ['websocket', 'polling'],
    pingInterval: config.socketPingIntervalMs,
    pingTimeout: config.socketPingTimeoutMs,
    maxHttpBufferSize: WS_MAX_BUFFER_BYTES,
  };
  if (config.corsOrigin.length > 0) {
    serverOptions.cors = {
      origin: config.corsOrigin,
      credentials: true,
    };
  }

  const io: MafiaServer = new Server<ClientToServerEvents, ServerToClientEvents>(
    httpServer,
    serverOptions,
  );

  io.use((_socket, next) => {
    // Engine.IO increments clientsCount before Socket.IO middleware runs.
    if (io.engine.clientsCount > config.maxConnections) {
      logger?.warn(
        { activeConnections: io.engine.clientsCount, maxConnections: config.maxConnections },
        'Rejected socket connection: max connections reached',
      );
      next(new Error('SERVER_BUSY'));
      return;
    }
    next();
  });

  io.engine.on('connection_error', (err) => {
    logger?.warn(
      { code: err.code, message: err.message },
      'Engine.IO connection error',
    );
  });

  function getClientIp(socket: MafiaSocket): string {
    if (config.trustProxy) {
      const xff = socket.handshake.headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.trim().length > 0) {
        // Under a single trusted reverse proxy, the proxy appends the real client IP on the right.
        const parts = xff.split(',');
        for (let i = parts.length - 1; i >= 0; i -= 1) {
          const candidate = parts[i]?.trim();
          if (candidate) {
            return candidate;
          }
        }
      }
    }
    return socket.handshake.address || 'unknown';
  }

  function replyOk<T = undefined>(
    ack: unknown,
    data?: T,
  ): void {
    if (typeof ack !== 'function') {
      return;
    }
    const response: AckResponse<T> = {
      ok: true,
      serverTimeMs: nowFn(),
    };
    if (data !== undefined) {
      response.data = data;
    }
    (ack as (res: AckResponse<T>) => void)(response);
  }

  function replyError(
    ack: unknown,
    code: ErrorCode,
    message: string,
  ): void {
    if (typeof ack !== 'function') {
      return;
    }
    (ack as (res: AckResponse<never>) => void)({
      ok: false,
      code,
      message,
      serverTimeMs: nowFn(),
    });
  }

  function checkRateLimitKey(key: string, bucket: RateLimitBucket, ack: unknown): boolean {
    if (!rateLimiter.consume(key, bucket)) {
      replyError(ack, 'RATE_LIMITED', 'Too many requests. Please slow down.');
      return false;
    }
    return true;
  }

  function checkRateLimit(socket: MafiaSocket, bucket: RateLimitBucket, ack: unknown): boolean {
    return checkRateLimitKey(socket.id, bucket, ack);
  }

  function playerRateLimitKey(ctx: SocketContext): string {
    return `player:${ctx.roomCode}:${ctx.playerId}`;
  }

  function parsePayload<S extends z.ZodTypeAny>(
    schema: S,
    raw: unknown,
    ack: unknown,
    defaultEmpty = false,
  ): { ok: true; data: z.output<S> } | { ok: false } {
    const candidate = defaultEmpty && raw === undefined ? {} : raw;
    const parsed = schema.safeParse(candidate);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? 'Invalid request payload';
      replyError(ack, 'INVALID_PAYLOAD', firstIssue);
      return { ok: false };
    }
    return { ok: true, data: parsed.data };
  }

  function cancelProgressBroadcast(roomCode: string): void {
    const key = roomCode.toUpperCase();
    const timer = progressTimers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      progressTimers.delete(key);
    }
  }

  function scheduleProgressBroadcast(roomCode: string, expectedPhaseVersion: number): void {
    const key = roomCode.toUpperCase();
    // If a coalesced snapshot is pending with an excluded player, clear exclusions so the
    // pending snapshot includes everyone and nobody loses this progress update when it cancels progressTimers.
    if (snapshotTimers.has(key)) {
      snapshotExcludedPlayers.delete(key);
    }
    if (progressTimers.has(key)) {
      return;
    }
    const timer = setTimeout(() => {
      progressTimers.delete(key);
      const latest = roomStore.get(key);
      if (!latest || latest.phaseVersion !== expectedPhaseVersion) {
        return;
      }
      const progress = projectStateProgress(latest, nowFn());
      if (progress !== null) {
        io.to(roomChannel(latest.roomCode)).emit(SERVER_EVENTS.STATE_PROGRESS, progress);
      }
    }, progressCoalesceMs);
    progressTimers.set(key, timer);
  }

  function emitSnapshotToPlayer(
    room: Readonly<RoomState>,
    playerId: string,
    serverTimeMs: number = nowFn(),
  ): void {
    const player = Object.prototype.hasOwnProperty.call(room.players, playerId)
      ? room.players[playerId]
      : undefined;
    if (!player || !player.isConnected || player.activeSocketId === null) {
      return;
    }
    const snapshot = projectRoomForPlayer(room, player.id, serverTimeMs);
    io.to(player.activeSocketId).emit(SERVER_EVENTS.STATE_SNAPSHOT, snapshot);
  }

  function cancelSnapshotBroadcast(roomCode: string): void {
    const key = roomCode.toUpperCase();
    snapshotExcludedPlayers.delete(key);
    const timer = snapshotTimers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      snapshotTimers.delete(key);
    }
  }

  function emitSnapshotToAll(room: Readonly<RoomState>): void {
    cancelProgressBroadcast(room.roomCode);
    cancelSnapshotBroadcast(room.roomCode);
    const serverTimeMs = nowFn();
    for (const playerId of room.playerOrder) {
      const player = room.players[playerId];
      if (!player || !player.isConnected || player.activeSocketId === null) {
        continue;
      }
      const snapshot = projectRoomForPlayer(room, player.id, serverTimeMs);
      io.to(player.activeSocketId).emit(SERVER_EVENTS.STATE_SNAPSHOT, snapshot);
    }
  }

  function scheduleSnapshotToAll(roomCode: string, excludeIfFresh?: string): void {
    const key = roomCode.toUpperCase();
    if (snapshotTimers.has(key)) {
      // Another mutation happened during the coalescing window: everyone needs the latest state.
      snapshotExcludedPlayers.delete(key);
      return;
    }
    if (snapshotCoalesceMs <= 0) {
      const latest = roomStore.get(key);
      if (latest) {
        cancelProgressBroadcast(latest.roomCode);
        const serverTimeMs = nowFn();
        for (const playerId of latest.playerOrder) {
          if (playerId === excludeIfFresh) continue;
          const player = latest.players[playerId];
          if (!player || !player.isConnected || player.activeSocketId === null) continue;
          io.to(player.activeSocketId).emit(
            SERVER_EVENTS.STATE_SNAPSHOT,
            projectRoomForPlayer(latest, player.id, serverTimeMs),
          );
        }
      }
      return;
    }
    if (excludeIfFresh !== undefined) {
      snapshotExcludedPlayers.set(key, new Set([excludeIfFresh]));
    } else {
      snapshotExcludedPlayers.delete(key);
    }
    const timer = setTimeout(() => {
      snapshotTimers.delete(key);
      const excluded = snapshotExcludedPlayers.get(key);
      snapshotExcludedPlayers.delete(key);
      const latest = roomStore.get(key);
      if (!latest) {
        return;
      }
      cancelProgressBroadcast(latest.roomCode);
      const serverTimeMs = nowFn();
      for (const playerId of latest.playerOrder) {
        if (excluded?.has(playerId)) {
          continue;
        }
        const player = latest.players[playerId];
        if (!player || !player.isConnected || player.activeSocketId === null) {
          continue;
        }
        const snapshot = projectRoomForPlayer(latest, player.id, serverTimeMs);
        io.to(player.activeSocketId).emit(SERVER_EVENTS.STATE_SNAPSHOT, snapshot);
      }
    }, snapshotCoalesceMs);
    snapshotTimers.set(key, timer);
  }

  function applyEffects(room: RoomState, effects: EngineEffects): void {
    const kChannel = killersChannel(room.roomCode);

    for (const playerId of effects.killersLeave) {
      const socketId = room.players[playerId]?.activeSocketId;
      if (socketId) {
        io.sockets.sockets.get(socketId)?.leave(kChannel);
      }
    }

    for (const playerId of effects.killersJoin) {
      const player = room.players[playerId];
      if (player?.isAlive && player.role === 'KILLER' && player.activeSocketId) {
        io.sockets.sockets.get(player.activeSocketId)?.join(kChannel);
      }
    }

    roomStore.save(room);

    if (!isActiveGamePhase(room.phase)) {
      timerScheduler.cancelHostDisconnectPause(room.roomCode);
    }

    if (effects.timerSpec !== null) {
      if (effects.timerSpec.action === 'CANCEL') {
        timerScheduler.cancel(room.roomCode);
      } else {
        const spec = effects.timerSpec;
        timerScheduler.schedule(
          room.roomCode,
          spec.phaseVersion,
          spec.durationMs,
          (expiredRoom, expectedVersion, expiredAtMs) => {
            try {
              const res = advancePhaseOnTimeout(expiredRoom, expectedVersion, expiredAtMs);
              if (res.ok) {
                applyEffects(res.room, res.effects);
              }
            } catch (err) {
              logger?.error(
                {
                  roomCode: expiredRoom.roomCode,
                  phaseVersion: expectedVersion,
                  errName: err instanceof Error ? err.name : 'UnknownError',
                },
                'Unhandled timer expiration error',
              );
            }
          },
        );
      }
    }

    if (effects.snapshotAll) {
      emitSnapshotToAll(room);
    } else {
      if (effects.snapshotTo.length > 0) {
        const serverTimeMs = nowFn();
        const seen = new Set<string>();
        for (const playerId of effects.snapshotTo) {
          if (seen.has(playerId)) continue;
          seen.add(playerId);
          emitSnapshotToPlayer(room, playerId, serverTimeMs);
        }
      }
      if (effects.progressUpdate) {
        scheduleProgressBroadcast(room.roomCode, room.phaseVersion);
      }
    }

    if (effects.killerGridBroadcast) {
      io.to(kChannel).emit(SERVER_EVENTS.KILLER_GRID_UPDATE, projectKillerGrid(room));
    }

    if (effects.policeResultTo !== null) {
      const policePlayer = room.players[effects.policeResultTo.playerId];
      if (policePlayer?.isConnected && policePlayer.activeSocketId !== null) {
        io.to(policePlayer.activeSocketId).emit(
          SERVER_EVENTS.POLICE_RESULT,
          effects.policeResultTo.dto,
        );
      }
    }

    if (effects.audioCues.length > 0) {
      audioCueDispatcher.emitCuesToHost(io, room, effects.audioCues);
    }

    demoBotRunner.onRoomUpdated(room, (roomCode, fn) => {
      try {
        const latest = roomStore.get(roomCode);
        if (!latest) return;
        const res = fn(latest, nowFn());
        if (res.ok) {
          applyEffects(res.room, res.effects);
        }
      } catch (err) {
        logger?.error(
          {
            roomCode,
            errName: err instanceof Error ? err.name : 'UnknownError',
          },
          'Unhandled demo bot action error',
        );
      }
    });
  }

  function runSafe(
    eventName: string,
    socket: MafiaSocket,
    ack: unknown,
    fn: () => void,
  ): void {
    try {
      fn();
    } catch (err) {
      logger?.error(
        { eventName, socketId: socket.id, errName: err instanceof Error ? err.name : 'UnknownError' },
        'Unhandled socket event error',
      );
      replyError(ack, 'INVALID_PAYLOAD', 'Unexpected server error');
    }
  }

  function runAuthedCommand<S extends z.ZodTypeAny>(
    eventName: string,
    socket: MafiaSocket,
    rawPayload: unknown,
    ack: unknown,
    schema: S,
    bucket: RateLimitBucket,
    defaultEmpty: boolean,
    handler: (room: RoomState, playerId: string, data: z.output<S>, nowMs: number) => EngineResult,
  ): void {
    runSafe(eventName, socket, ack, () => {
      const ctx = sessionManager.getContextBySocket(socket.id);
      if (!ctx) {
        if (!checkRateLimit(socket, bucket, ack)) return;
        replyError(ack, 'UNAUTHORIZED', 'Not authenticated in any room');
        return;
      }
      if (!checkRateLimitKey(playerRateLimitKey(ctx), bucket, ack)) return;
      const parsed = parsePayload(schema, rawPayload, ack, defaultEmpty);
      if (!parsed.ok) return;

      const room = roomStore.get(ctx.roomCode);
      if (!room) {
        replyError(ack, 'ROOM_NOT_FOUND', 'Room not found or expired');
        return;
      }

      const result = handler(room, ctx.playerId, parsed.data, nowFn());
      if (!result.ok) {
        replyError(ack, result.code, result.message);
        return;
      }

      applyEffects(result.room, result.effects);
      replyOk(ack);
    });
  }

  function scheduleHostPauseOnDisconnect(
    room: RoomState,
    hostPlayerId: string,
    delayMs: number = config.hostDisconnectPauseMs,
  ): void {
    timerScheduler.scheduleHostDisconnectPause(
      room.roomCode,
      delayMs,
      (currentRoom, pauseAtMs) => {
        try {
          const res = pauseGame(currentRoom, hostPlayerId, pauseAtMs, {
            byHostDisconnect: true,
          });
          if (res.ok) {
            applyEffects(res.room, res.effects);
          } else {
            logger?.warn(
              { roomCode: currentRoom.roomCode, code: res.code },
              'Host disconnect auto-pause skipped',
            );
          }
        } catch (err) {
          logger?.error(
            {
              roomCode: currentRoom.roomCode,
              errName: err instanceof Error ? err.name : 'UnknownError',
            },
            'Unhandled host disconnect auto-pause error',
          );
        }
      },
    );
  }

  function finalizeDetachedPriorContext(
    socket: MafiaSocket,
    priorCtx: SocketContext,
    nextRoomCode: string,
    nextPlayerId: string,
  ): void {
    if (priorCtx.roomCode === nextRoomCode && priorCtx.playerId === nextPlayerId) {
      return;
    }
    if (priorCtx.roomCode !== nextRoomCode) {
      socket.leave(roomChannel(priorCtx.roomCode));
    }
    socket.leave(killersChannel(priorCtx.roomCode));

    const priorRoom = roomStore.get(priorCtx.roomCode);
    if (!priorRoom) {
      return;
    }
    emitSnapshotToAll(priorRoom);

    const priorPlayer = Object.prototype.hasOwnProperty.call(priorRoom.players, priorCtx.playerId)
      ? priorRoom.players[priorCtx.playerId]
      : undefined;
    if (priorPlayer?.isHost && !priorPlayer.isConnected && isActiveGamePhase(priorRoom.phase)) {
      scheduleHostPauseOnDisconnect(priorRoom, priorPlayer.id);
    }
  }

  function cleanupRoomRateLimits(room: Readonly<RoomState>, extraPlayerIds: readonly string[] = []): void {
    rateLimiter.cleanupByPrefix(`player:${room.roomCode}:`);
    for (const id of room.playerOrder) {
      rateLimiter.cleanup(`reconnect:${id}`);
    }
    for (const id of extraPlayerIds) {
      rateLimiter.cleanup(`reconnect:${id}`);
    }
  }

  function handleRoomEvicted(room: RoomState, evictedSocketIds: readonly string[]): void {
    cancelProgressBroadcast(room.roomCode);
    cancelSnapshotBroadcast(room.roomCode);
    cleanupRoomRateLimits(room);
    demoBotRunner.cleanupRoom(room.roomCode);
    timerScheduler.cancelRoom(room.roomCode);
    const rChannel = roomChannel(room.roomCode);
    const kChannel = killersChannel(room.roomCode);
    for (const socketId of evictedSocketIds) {
      const sock = io.sockets.sockets.get(socketId);
      if (!sock) continue;
      sock.emit(SERVER_EVENTS.ERROR_ACTION, {
        code: 'ROOM_NOT_FOUND',
        message: 'Room expired due to inactivity',
      });
      sock.leave(rChannel);
      sock.leave(kChannel);
    }
  }

  io.on('connection', (socket: MafiaSocket) => {
    socket.on(CLIENT_EVENTS.ROOM_CREATE, (rawPayload, ack) => {
      runSafe(CLIENT_EVENTS.ROOM_CREATE, socket, ack, () => {
        if (!checkRateLimit(socket, 'default', ack)) return;
        if (!checkRateLimitKey(`ip:${getClientIp(socket)}`, 'ip_entry', ack)) return;
        const parsed = parsePayload(roomCreateSchema, rawPayload, ack);
        if (!parsed.ok) return;

        if (roomStore.count() >= config.maxRooms) {
          replyError(ack, 'ROOM_FULL', 'Server has reached maximum active rooms. Please try again later.');
          return;
        }

        const priorCtx = sessionManager.getContextBySocket(socket.id);
        const created = sessionManager.createRoom(parsed.data.displayName, socket.id);
        if (priorCtx) {
          finalizeDetachedPriorContext(socket, priorCtx, created.room.roomCode, created.player.id);
        }
        socket.join(roomChannel(created.room.roomCode));

        const sessionData: RoomSessionData = {
          roomCode: created.room.roomCode,
          playerId: created.player.id,
          sessionToken: created.sessionToken,
        };
        replyOk(ack, sessionData);
        emitSnapshotToAll(created.room);
      });
    });

    socket.on(CLIENT_EVENTS.ROOM_CREATE_DEMO, (rawPayload, ack) => {
      runSafe(CLIENT_EVENTS.ROOM_CREATE_DEMO, socket, ack, () => {
        if (!checkRateLimit(socket, 'default', ack)) return;
        if (!checkRateLimitKey(`ip:${getClientIp(socket)}`, 'ip_entry', ack)) return;
        const parsed = parsePayload(roomCreateDemoSchema, rawPayload, ack);
        if (!parsed.ok) return;

        if (roomStore.count() >= config.maxRooms) {
          replyError(ack, 'ROOM_FULL', 'Server has reached maximum active rooms. Please try again later.');
          return;
        }

        if (!config.demoAccessId || !config.demoAccessCode) {
          replyError(ack, 'UNAUTHORIZED', 'Demo mode is not enabled on this server.');
          return;
        }
        if (
          !verifyDemoCredentials(
            parsed.data.demoId,
            parsed.data.passcode,
            config.demoAccessId,
            config.demoAccessCode,
          )
        ) {
          replyError(ack, 'UNAUTHORIZED', 'Invalid demo ID or passcode.');
          return;
        }

        const priorCtx = sessionManager.getContextBySocket(socket.id);
        const created = sessionManager.createRoom(parsed.data.displayName, socket.id);
        if (priorCtx) {
          finalizeDetachedPriorContext(socket, priorCtx, created.room.roomCode, created.player.id);
        }
        demoBotRunner.createBotsForRoom(
          created.room,
          parsed.data.totalPlayers - 1,
          parsed.data.preferredRole,
          nowFn(),
        );
        roomStore.save(created.room);
        socket.join(roomChannel(created.room.roomCode));

        const sessionData: RoomSessionData = {
          roomCode: created.room.roomCode,
          playerId: created.player.id,
          sessionToken: created.sessionToken,
        };
        replyOk(ack, sessionData);
        emitSnapshotToAll(created.room);
      });
    });

    socket.on(CLIENT_EVENTS.ROOM_JOIN, (rawPayload, ack) => {
      runSafe(CLIENT_EVENTS.ROOM_JOIN, socket, ack, () => {
        if (!checkRateLimit(socket, 'default', ack)) return;
        if (!checkRateLimitKey(`ip:${getClientIp(socket)}`, 'ip_entry', ack)) return;
        const parsed = parsePayload(roomJoinSchema, rawPayload, ack);
        if (!parsed.ok) return;

        const priorCtx = sessionManager.getContextBySocket(socket.id);
        const joined = sessionManager.joinRoom(
          parsed.data.roomCode,
          parsed.data.displayName,
          socket.id,
        );
        if (!joined.ok) {
          replyError(ack, joined.code, joined.message);
          return;
        }

        if (priorCtx) {
          finalizeDetachedPriorContext(socket, priorCtx, joined.room.roomCode, joined.player.id);
        }
        socket.join(roomChannel(joined.room.roomCode));

        const sessionData: RoomSessionData = {
          roomCode: joined.room.roomCode,
          playerId: joined.player.id,
          sessionToken: joined.sessionToken,
        };
        replyOk(ack, sessionData);
        emitSnapshotToPlayer(joined.room, joined.player.id);
        scheduleSnapshotToAll(joined.room.roomCode, joined.player.id);
      });
    });

    socket.on(CLIENT_EVENTS.ROOM_LEAVE, (rawPayload, ack) => {
      runSafe(CLIENT_EVENTS.ROOM_LEAVE, socket, ack, () => {
        const ctx = sessionManager.getContextBySocket(socket.id);
        if (!ctx) {
          if (!checkRateLimit(socket, 'default', ack)) return;
          replyError(ack, 'UNAUTHORIZED', 'Not authenticated in any room');
          return;
        }
        if (!checkRateLimitKey(playerRateLimitKey(ctx), 'default', ack)) return;
        const parsed = parsePayload(emptyPayloadSchema, rawPayload, ack, true);
        if (!parsed.ok) return;

        const room = roomStore.get(ctx.roomCode);
        if (!room) {
          replyError(ack, 'ROOM_NOT_FOUND', 'Room not found or expired');
          return;
        }

        const result = leaveRoom(room, ctx.playerId, nowFn(), {
          isBot: (id) => demoBotRunner.isBot(room.roomCode, id),
        });
        if (!result.ok) {
          replyError(ack, result.code, result.message);
          return;
        }

        sessionManager.removePlayerFromRoom(room.roomCode, ctx.playerId);
        socket.leave(roomChannel(room.roomCode));
        socket.leave(killersChannel(room.roomCode));

        if (result.roomDeleted) {
          cancelProgressBroadcast(room.roomCode);
          cancelSnapshotBroadcast(room.roomCode);
          cleanupRoomRateLimits(room, [ctx.playerId]);
          demoBotRunner.cleanupRoom(room.roomCode);
          timerScheduler.cancelRoom(room.roomCode);
          roomStore.delete(room.roomCode);
        } else {
          rateLimiter.cleanup(`reconnect:${ctx.playerId}`);
          rateLimiter.cleanup(`player:${room.roomCode}:${ctx.playerId}`);
          applyEffects(result.room, result.effects);
        }

        replyOk(ack);
      });
    });

    socket.on(CLIENT_EVENTS.ROOM_RECONNECT, (rawPayload, ack) => {
      runSafe(CLIENT_EVENTS.ROOM_RECONNECT, socket, ack, () => {
        if (!checkRateLimit(socket, 'default', ack)) return;
        if (!checkRateLimitKey(`ip:${getClientIp(socket)}`, 'ip_entry', ack)) return;
        const parsed = parsePayload(roomReconnectSchema, rawPayload, ack);
        if (!parsed.ok) return;

        const priorCtx = sessionManager.getContextBySocket(socket.id);
        const reconnected = sessionManager.authenticateReconnect(
          parsed.data.roomCode,
          parsed.data.playerId,
          parsed.data.sessionToken,
          socket.id,
        );
        if (!reconnected.ok) {
          replyError(ack, reconnected.code, reconnected.message);
          return;
        }
        if (!checkRateLimitKey(`reconnect:${reconnected.player.id}`, 'default', ack)) return;

        const { room, player, supersededSocketId, presenceChanged, isSameSocketAwayOnly } = reconnected;
        if (priorCtx) {
          finalizeDetachedPriorContext(socket, priorCtx, room.roomCode, player.id);
        }
        if (supersededSocketId !== null) {
          const oldSocket = io.sockets.sockets.get(supersededSocketId);
          if (oldSocket) {
            oldSocket.emit(SERVER_EVENTS.SESSION_SUPERSEDED, { reason: 'NEW_TAB_CONNECTED' });
            oldSocket.disconnect(true);
          }
        }

        socket.join(roomChannel(room.roomCode));
        const kChannel = killersChannel(room.roomCode);
        if (player.isAlive && player.role === 'KILLER' && isActiveGamePhase(room.phase)) {
          socket.join(kChannel);
        } else {
          socket.leave(kChannel);
        }

        if (player.isHost) {
          timerScheduler.cancelHostDisconnectPause(room.roomCode);
        }

        replyOk(ack);
        const suppressNightAwayBroadcast =
          isSameSocketAwayOnly === true && NIGHT_PHASES.has(room.phase) && !room.isPaused;
        if (presenceChanged && !suppressNightAwayBroadcast) {
          emitSnapshotToPlayer(room, player.id);
          scheduleSnapshotToAll(room.roomCode, player.id);
        } else {
          emitSnapshotToPlayer(room, player.id);
        }

        // Re-push active private role state (never replay stale audio cues)
        if (player.isAlive && player.role === 'KILLER' && room.phase === 'KILLER_PHASE') {
          socket.emit(SERVER_EVENTS.KILLER_GRID_UPDATE, projectKillerGrid(room));
        } else if (player.isAlive && player.role === 'POLICE' && room.phase === 'POLICE_PHASE') {
          const policeResult = projectPoliceResult(room, player.id);
          if (policeResult !== null) {
            socket.emit(SERVER_EVENTS.POLICE_RESULT, policeResult);
          }
        }
      });
    });

    socket.on(CLIENT_EVENTS.ROOM_READY, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.ROOM_READY,
        socket,
        rawPayload,
        ack,
        roomReadySchema,
        'default',
        false,
        (room, playerId, data, nowMs) => setLobbyReady(room, playerId, data.ready, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.ROOM_CONFIG_UPDATE, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.ROOM_CONFIG_UPDATE,
        socket,
        rawPayload,
        ack,
        roomConfigUpdateSchema,
        'config_update',
        false,
        (room, playerId, data, nowMs) => updateConfig(room, playerId, data, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.ROOM_KICK, (rawPayload, ack) => {
      runSafe(CLIENT_EVENTS.ROOM_KICK, socket, ack, () => {
        const ctx = sessionManager.getContextBySocket(socket.id);
        if (!ctx) {
          if (!checkRateLimit(socket, 'default', ack)) return;
          replyError(ack, 'UNAUTHORIZED', 'Not authenticated in any room');
          return;
        }
        if (!checkRateLimitKey(playerRateLimitKey(ctx), 'default', ack)) return;
        const parsed = parsePayload(roomKickSchema, rawPayload, ack);
        if (!parsed.ok) return;

        const room = roomStore.get(ctx.roomCode);
        if (!room) {
          replyError(ack, 'ROOM_NOT_FOUND', 'Room not found or expired');
          return;
        }

        const result = kickPlayer(room, ctx.playerId, parsed.data.targetPlayerId, nowFn());
        if (!result.ok) {
          replyError(ack, result.code, result.message);
          return;
        }

        const kickedSocketId = sessionManager.removePlayerFromRoom(
          room.roomCode,
          parsed.data.targetPlayerId,
        );
        rateLimiter.cleanup(`player:${room.roomCode}:${parsed.data.targetPlayerId}`);
        rateLimiter.cleanup(`reconnect:${parsed.data.targetPlayerId}`);
        demoBotRunner.removeBotIfPresent(room.roomCode, parsed.data.targetPlayerId);
        if (kickedSocketId !== null) {
          const kickedSocket = io.sockets.sockets.get(kickedSocketId);
          if (kickedSocket) {
            kickedSocket.emit(SERVER_EVENTS.ERROR_ACTION, {
              code: 'UNAUTHORIZED',
              message: 'You were removed from the room by the Host',
            });
            kickedSocket.leave(roomChannel(room.roomCode));
            kickedSocket.leave(killersChannel(room.roomCode));
          }
        }

        applyEffects(result.room, result.effects);
        replyOk(ack);
      });
    });

    socket.on(CLIENT_EVENTS.ROOM_START, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.ROOM_START,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => {
          const result = startGame(room, playerId, nowMs);
          if (result.ok) {
            demoBotRunner.applyHostPreferredRole(result.room, result.effects);
          }
          return result;
        },
      );
    });

    socket.on(CLIENT_EVENTS.ROOM_PLAY_AGAIN, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.ROOM_PLAY_AGAIN,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => playAgain(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.ROLE_ACK, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.ROLE_ACK,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => ackRole(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.NIGHT_KILLER_CONFIRM, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.NIGHT_KILLER_CONFIRM,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => killerConfirm(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.NIGHT_KILLER_SELECT, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.NIGHT_KILLER_SELECT,
        socket,
        rawPayload,
        ack,
        killerSelectSchema,
        'killer_select',
        false,
        (room, playerId, data, nowMs) => killerSelect(room, playerId, data, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM,
        socket,
        rawPayload,
        ack,
        targetIdSchema,
        'default',
        false,
        (room, playerId, data, nowMs) => doctorConfirm(room, playerId, data.targetId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.NIGHT_POLICE_CONFIRM,
        socket,
        rawPayload,
        ack,
        targetIdSchema,
        'default',
        false,
        (room, playerId, data, nowMs) => policeConfirm(room, playerId, data.targetId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.DAY_VOTE_CONFIRM, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.DAY_VOTE_CONFIRM,
        socket,
        rawPayload,
        ack,
        voteConfirmSchema,
        'default',
        false,
        (room, playerId, data, nowMs) => voteConfirm(room, playerId, data.targetId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.HOST_PAUSE, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.HOST_PAUSE,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => pauseGame(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.HOST_RESUME, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.HOST_RESUME,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => resumeGame(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.HOST_END_DISCUSSION, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.HOST_END_DISCUSSION,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => endDiscussionEarly(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.HOST_FORCE_ADVANCE, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.HOST_FORCE_ADVANCE,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => forceAdvance(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.HOST_RESTART_LOBBY, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.HOST_RESTART_LOBBY,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => restartToLobby(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.HOST_END_GAME, (rawPayload, ack) => {
      runAuthedCommand(
        CLIENT_EVENTS.HOST_END_GAME,
        socket,
        rawPayload,
        ack,
        emptyPayloadSchema,
        'default',
        true,
        (room, playerId, _data, nowMs) => endGame(room, playerId, nowMs),
      );
    });

    socket.on(CLIENT_EVENTS.CLIENT_PRESENCE, (rawPayload, ack) => {
      runSafe(CLIENT_EVENTS.CLIENT_PRESENCE, socket, ack, () => {
        const ctx = sessionManager.getContextBySocket(socket.id);
        if (!ctx) {
          if (!checkRateLimit(socket, 'default', ack)) return;
          replyError(ack, 'UNAUTHORIZED', 'Not authenticated in any room');
          return;
        }
        if (!checkRateLimitKey(playerRateLimitKey(ctx), 'default', ack)) return;
        const parsed = parsePayload(clientPresenceSchema, rawPayload, ack);
        if (!parsed.ok) return;

        const room = roomStore.get(ctx.roomCode);
        if (!room) {
          replyError(ack, 'ROOM_NOT_FOUND', 'Room not found or expired');
          return;
        }

        const nowMs = nowFn();
        const result = setPlayerPresence(room, ctx.playerId, parsed.data.away, nowMs);
        if (!result.ok) {
          replyError(ack, result.code, result.message);
          return;
        }

        const actor = room.players[ctx.playerId];
        if (actor?.isHost && isActiveGamePhase(room.phase)) {
          if (parsed.data.away) {
            if (!room.isPaused) {
              scheduleHostPauseOnDisconnect(room, actor.id, DEFAULT_HOST_AWAY_PAUSE_MS);
            }
          } else {
            timerScheduler.cancelHostDisconnectPause(room.roomCode);
          }
        }

        applyEffects(result.room, result.effects);
        replyOk(ack);
      });
    });

    socket.on(CLIENT_EVENTS.HOST_CLAIM, (rawPayload, ack) => {
      runSafe(CLIENT_EVENTS.HOST_CLAIM, socket, ack, () => {
        const ctx = sessionManager.getContextBySocket(socket.id);
        if (!ctx) {
          if (!checkRateLimit(socket, 'default', ack)) return;
          replyError(ack, 'UNAUTHORIZED', 'Not authenticated in any room');
          return;
        }
        if (!checkRateLimitKey(playerRateLimitKey(ctx), 'default', ack)) return;
        const parsed = parsePayload(emptyPayloadSchema, rawPayload, ack, true);
        if (!parsed.ok) return;

        const room = roomStore.get(ctx.roomCode);
        if (!room) {
          replyError(ack, 'ROOM_NOT_FOUND', 'Room not found or expired');
          return;
        }

        const result = claimHost(room, ctx.playerId, nowFn());
        if (!result.ok) {
          replyError(ack, result.code, result.message);
          return;
        }

        timerScheduler.cancelHostDisconnectPause(room.roomCode);
        applyEffects(result.room, result.effects);
        replyOk(ack);
      });
    });

    socket.on('disconnect', () => {
      rateLimiter.cleanup(socket.id);
      const disc = sessionManager.handleDisconnect(socket.id);
      if (!disc) {
        return;
      }

      scheduleSnapshotToAll(disc.room.roomCode);

      if (disc.wasHost && isActiveGamePhase(disc.room.phase)) {
        scheduleHostPauseOnDisconnect(disc.room, disc.player.id);
      }
    });
  });

  async function close(): Promise<void> {
    for (const timer of progressTimers.values()) {
      clearTimeout(timer);
    }
    progressTimers.clear();
    for (const timer of snapshotTimers.values()) {
      clearTimeout(timer);
    }
    snapshotTimers.clear();
    snapshotExcludedPlayers.clear();
    demoBotRunner.clearAll();
    io.disconnectSockets(true);
    if (httpServer.listening) {
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
    } else {
      io.close();
    }
  }

  return {
    io,
    handleRoomEvicted,
    close,
  };
}
