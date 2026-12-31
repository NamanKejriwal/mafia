import {
  DEFAULT_EMPTY_ROOM_TTL_MS,
  DEFAULT_HOST_DISCONNECT_PAUSE_MS,
  DEFAULT_JANITOR_INTERVAL_MS,
  DEFAULT_MAX_CONNECTIONS,
  DEFAULT_MAX_ROOMS,
  DEFAULT_ROOM_TTL_MS,
  SOCKET_PING_INTERVAL_MS,
  SOCKET_PING_TIMEOUT_MS,
} from '@mafia/shared';
import { z } from 'zod';

const trimEnvToUndefined = (val: unknown): unknown => {
  if (typeof val !== 'string') {
    return val;
  }
  const trimmed = val.trim();
  return trimmed === '' ? undefined : trimmed;
};

const envString = (fallback: string) =>
  z.preprocess(trimEnvToUndefined, z.string().min(1).default(fallback));

const optionalEnvString = z.preprocess(trimEnvToUndefined, z.string().default(''));

const positiveIntFromEnv = (fallback: number) =>
  z.preprocess(
    (val) => {
      const normalized = trimEnvToUndefined(val);
      return normalized === undefined ? fallback : Number(normalized);
    },
    z.number().int().positive(),
  );

const envSchema = z
  .object({
    HOST: envString('0.0.0.0'),
    PORT: z.preprocess(
      (val) => {
        const normalized = trimEnvToUndefined(val);
        return normalized === undefined ? 3000 : Number(normalized);
      },
      z.number().int().min(0).max(65535),
    ),
    NODE_ENV: z.preprocess(
      trimEnvToUndefined,
      z.enum(['development', 'production', 'test']).default('development'),
    ),
    LOG_LEVEL: z.preprocess(
      trimEnvToUndefined,
      z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
    ),
    ROOM_TTL_MS: positiveIntFromEnv(DEFAULT_ROOM_TTL_MS),
    EMPTY_ROOM_TTL_MS: positiveIntFromEnv(DEFAULT_EMPTY_ROOM_TTL_MS),
    JANITOR_INTERVAL_MS: positiveIntFromEnv(DEFAULT_JANITOR_INTERVAL_MS),
    HOST_DISCONNECT_PAUSE_MS: positiveIntFromEnv(DEFAULT_HOST_DISCONNECT_PAUSE_MS),
    MAX_ROOMS: positiveIntFromEnv(DEFAULT_MAX_ROOMS),
    MAX_CONNECTIONS: positiveIntFromEnv(DEFAULT_MAX_CONNECTIONS),
    SOCKET_PING_INTERVAL_MS: positiveIntFromEnv(SOCKET_PING_INTERVAL_MS),
    SOCKET_PING_TIMEOUT_MS: positiveIntFromEnv(SOCKET_PING_TIMEOUT_MS),
    TRUST_PROXY: z.preprocess((val) => {
      const normalized = trimEnvToUndefined(val);
      if (normalized === undefined) return false;
      if (typeof normalized === 'boolean') return normalized;
      if (typeof normalized === 'string') {
        const lower = normalized.toLowerCase();
        if (lower === 'true' || lower === '1') return true;
        if (lower === 'false' || lower === '0') return false;
      }
      return normalized;
    }, z.boolean().default(false)),
    CORS_ORIGIN: optionalEnvString,
    DEMO_ACCESS_ID: optionalEnvString,
    DEMO_ACCESS_CODE: optionalEnvString,
    TLS_CERT_PATH: optionalEnvString,
    TLS_KEY_PATH: optionalEnvString,
  })
  .superRefine((env, ctx) => {
    const hasCert = env.TLS_CERT_PATH.length > 0;
    const hasKey = env.TLS_KEY_PATH.length > 0;
    if (hasCert !== hasKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'TLS_CERT_PATH and TLS_KEY_PATH must both be set or both be empty',
        path: [hasCert ? 'TLS_KEY_PATH' : 'TLS_CERT_PATH'],
      });
    }
  });

export interface ServerConfig {
  readonly host: string;
  readonly port: number;
  readonly nodeEnv: 'development' | 'production' | 'test';
  readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'silent';
  readonly roomTtlMs: number;
  readonly emptyRoomTtlMs: number;
  readonly janitorIntervalMs: number;
  readonly hostDisconnectPauseMs: number;
  readonly maxRooms: number;
  readonly maxConnections: number;
  readonly socketPingIntervalMs: number;
  readonly socketPingTimeoutMs: number;
  readonly trustProxy: boolean;
  readonly corsOrigin: string;
  readonly demoAccessId: string;
  readonly demoAccessCode: string;
  readonly tlsCertPath: string;
  readonly tlsKeyPath: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = envSchema.parse(env);
  return {
    host: parsed.HOST,
    port: parsed.PORT,
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL,
    roomTtlMs: parsed.ROOM_TTL_MS,
    emptyRoomTtlMs: parsed.EMPTY_ROOM_TTL_MS,
    janitorIntervalMs: parsed.JANITOR_INTERVAL_MS,
    hostDisconnectPauseMs: parsed.HOST_DISCONNECT_PAUSE_MS,
    maxRooms: parsed.MAX_ROOMS,
    maxConnections: parsed.MAX_CONNECTIONS,
    socketPingIntervalMs: parsed.SOCKET_PING_INTERVAL_MS,
    socketPingTimeoutMs: parsed.SOCKET_PING_TIMEOUT_MS,
    trustProxy: parsed.TRUST_PROXY,
    corsOrigin: parsed.CORS_ORIGIN,
    demoAccessId: parsed.DEMO_ACCESS_ID,
    demoAccessCode: parsed.DEMO_ACCESS_CODE,
    tlsCertPath: parsed.TLS_CERT_PATH,
    tlsKeyPath: parsed.TLS_KEY_PATH,
  };
}
