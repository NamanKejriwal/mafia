import { existsSync, readFileSync } from 'node:fs';
import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { loadConfig, type ServerConfig } from './config.js';
import { AudioCueDispatcher } from './services/audioCueDispatcher.js';
import { DemoBotRunner } from './services/demoBotRunner.js';
import { SessionManager } from './services/sessionManager.js';
import { TimerScheduler } from './services/timerScheduler.js';
import { RateLimiter } from './socket/rateLimiter.js';
import { attachSocketGateway, type MafiaServer } from './socket/socketGateway.js';
import { InMemoryRoomStore } from './store/inMemoryRoomStore.js';
import type { IRoomStore } from './store/roomStore.js';

export const PINO_REDACT_PATHS = [
  '*.sessionToken',
  '*.sessionTokenHash',
  '*.passcode',
  '*.demoId',
  '*.role',
  '*.killerSelections',
  '*.doctorSaves',
  '*.policeChecks',
  '*.myInvestigations',
  '*.votes',
] as const;

export interface BuildServerOptions {
  readonly config?: ServerConfig;
  readonly roomStore?: IRoomStore;
  readonly clientDistDir?: string;
}

export interface BuiltServer {
  readonly app: FastifyInstance<HttpServer | HttpsServer>;
  readonly io: MafiaServer;
  readonly roomStore: IRoomStore;
  readonly sessionManager: SessionManager;
  readonly timerScheduler: TimerScheduler;
  readonly rateLimiter: RateLimiter;
  close(): Promise<void>;
}

const DEFAULT_CLIENT_DIST_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../client/dist',
);

function createFastifyInstance(config: ServerConfig): FastifyInstance<HttpServer | HttpsServer> {
  const loggerConfig = {
    level: config.logLevel,
    redact: [...PINO_REDACT_PATHS],
  };

  if (config.tlsCertPath.length > 0 && config.tlsKeyPath.length > 0) {
    const cert = readFileSync(config.tlsCertPath);
    const key = readFileSync(config.tlsKeyPath);
    return Fastify({
      logger: loggerConfig,
      https: { cert, key },
    }) as unknown as FastifyInstance<HttpServer | HttpsServer>;
  }

  return Fastify({ logger: loggerConfig });
}

export async function buildServer(options: BuildServerOptions = {}): Promise<BuiltServer> {
  const config = options.config ?? loadConfig();
  const roomStore = options.roomStore ?? new InMemoryRoomStore();
  const clientDistDir = options.clientDistDir ?? DEFAULT_CLIENT_DIST_DIR;

  const app = createFastifyInstance(config);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        upgradeInsecureRequests: null,
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
    xContentTypeOptions: true,
  });

  let closed = false;
  let gatewayRef: ReturnType<typeof attachSocketGateway> | null = null;

  app.get('/health', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const mem = process.memoryUsage();
    return {
      status: 'ok',
      uptimeSec: Math.floor(process.uptime()),
      activeRooms: roomStore.count(),
      activeConnections: gatewayRef?.io.engine.clientsCount ?? 0,
      maxRooms: config.maxRooms,
      maxConnections: config.maxConnections,
      memoryRssMB: Number((mem.rss / 1_048_576).toFixed(2)),
      heapUsedMB: Number((mem.heapUsed / 1_048_576).toFixed(2)),
    };
  });

  app.get('/ready', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const activeRooms = roomStore.count();
    const activeConnections = gatewayRef?.io.engine.clientsCount ?? 0;
    if (closed) {
      return reply.code(503).send({ status: 'not_ready', reason: 'shutting_down' });
    }
    if (activeRooms >= config.maxRooms) {
      return reply.code(503).send({ status: 'not_ready', reason: 'max_rooms_reached', activeRooms });
    }
    if (activeConnections >= config.maxConnections) {
      return reply.code(503).send({ status: 'not_ready', reason: 'max_connections_reached', activeConnections });
    }
    return { status: 'ready', activeRooms, activeConnections };
  });

  const hasClientDist =
    existsSync(clientDistDir) && existsSync(path.join(clientDistDir, 'index.html'));

  if (hasClientDist) {
    await app.register(fastifyStatic, {
      serve: true,
      root: clientDistDir,
      prefix: '/',
      cacheControl: false,
      preCompressed: true,
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        if (normalized.endsWith('/index.html')) {
          res.setHeader('Cache-Control', 'no-store');
        } else if (normalized.endsWith('/sw.js')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (normalized.includes('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.setHeader('Vary', 'Accept-Encoding');
        }
      },
    });
  } else {
    app.log.warn(
      { clientDistDir },
      'Client dist directory not found; serving /health and Socket.IO only',
    );
  }

  app.setNotFoundHandler(async (request, reply) => {
    if (hasClientDist && request.method === 'GET') {
      const urlPath = request.url.split('?')[0] ?? '/';
      if (
        !urlPath.startsWith('/socket.io') &&
        urlPath !== '/health' &&
        urlPath !== '/ready' &&
        !urlPath.startsWith('/assets/') &&
        !urlPath.startsWith('/audio/')
      ) {
        reply.header('Cache-Control', 'no-store');
        return reply.sendFile('index.html');
      }
    }
    return reply.code(404).send({ error: 'Not Found' });
  });

  const timerScheduler = new TimerScheduler({
    getRoom: (code) => roomStore.get(code),
  });
  const sessionManager = new SessionManager(roomStore);
  const audioCueDispatcher = new AudioCueDispatcher();
  const demoBotRunner = new DemoBotRunner();
  const rateLimiter = new RateLimiter();

  const gateway = attachSocketGateway(app.server, {
    config,
    roomStore,
    sessionManager,
    timerScheduler,
    audioCueDispatcher,
    demoBotRunner,
    rateLimiter,
    logger: app.log,
  });
  gatewayRef = gateway;

  sessionManager.startJanitor(
    config.janitorIntervalMs,
    config.roomTtlMs,
    (room, evictedSocketIds) => {
      gateway.handleRoomEvicted(room, evictedSocketIds);
      app.log.info(
        { roomCode: room.roomCode, evictedSockets: evictedSocketIds.length },
        'Evicted idle room',
      );
    },
    config.emptyRoomTtlMs,
    () => {
      rateLimiter.pruneStale();
    },
  );

  async function close(): Promise<void> {
    if (closed) {
      return;
    }
    closed = true;
    sessionManager.stopJanitor();
    demoBotRunner.clearAll();
    timerScheduler.clearAll();
    await gateway.close();
    await app.close();
  }

  return {
    app,
    io: gateway.io,
    roomStore,
    sessionManager,
    timerScheduler,
    rateLimiter,
    close,
  };
}
