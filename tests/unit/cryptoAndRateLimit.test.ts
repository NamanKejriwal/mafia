import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EMPTY_ROOM_TTL_MS,
  DEFAULT_GAME_CONFIG,
  DEFAULT_HOST_DISCONNECT_PAUSE_MS,
  DEFAULT_JANITOR_INTERVAL_MS,
  DEFAULT_MAX_CONNECTIONS,
  DEFAULT_MAX_ROOMS,
  DEFAULT_ROOM_TTL_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SESSION_TOKEN_LENGTH,
  SOCKET_PING_INTERVAL_MS,
  SOCKET_PING_TIMEOUT_MS,
  type RoomState,
} from '@mafia/shared';
import { loadConfig } from '../../packages/server/src/config.js';
import { RateLimiter } from '../../packages/server/src/socket/rateLimiter.js';
import { InMemoryRoomStore } from '../../packages/server/src/store/inMemoryRoomStore.js';
import {
  generateRoomCode,
  generateSessionToken,
  hashToken,
  normalizeDisplayName,
  verifyToken,
} from '../../packages/server/src/utils/crypto.js';

function makeRoom(roomCode: string, updatedAt: number): RoomState {
  return {
    roomCode,
    createdAt: updatedAt,
    updatedAt,
    matchStartedAt: null,
    phase: 'LOBBY',
    phaseVersion: 0,
    roundNumber: 0,
    isPaused: false,
    pausedByHostDisconnect: false,
    pausedRemainingMs: null,
    pausedWakeBufferRemainingMs: null,
    phaseStartedAt: null,
    wakeBufferEndsAt: null,
    phaseEndsAt: null,
    config: { ...DEFAULT_GAME_CONFIG },
    players: {},
    playerOrder: [],
    night: null,
    vote: null,
    publicHistory: [],
    privateNightHistory: [],
    winner: null,
    lastAudioSeq: 0,
    lastAudioCue: null,
  };
}

describe('crypto utils', () => {
  it('generateRoomCode uses only ROOM_CODE_ALPHABET and respects existingCodes', () => {
    const alphabetSet = new Set(ROOM_CODE_ALPHABET.split(''));
    const existing = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode(existing);
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      for (const ch of code) {
        expect(alphabetSet.has(ch)).toBe(true);
      }
      expect(existing.has(code)).toBe(false);
      existing.add(code);
    }
  });

  it('generateRoomCode throws when maxAttempts is exhausted', () => {
    const alwaysHit = { has: () => true };
    expect(() => generateRoomCode(alwaysHit, 5)).toThrow();
  });

  it('generateSessionToken produces unique 32-char base64url tokens', () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    expect(a).toHaveLength(SESSION_TOKEN_LENGTH);
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(b).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(a).not.toBe(b);
  });

  it('hashToken and verifyToken match SHA-256 hex safely (case-insensitive) without throwing', () => {
    const token = generateSessionToken();
    const hash = hashToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyToken(token, hash)).toBe(true);
    expect(verifyToken(token, hash.toUpperCase())).toBe(true);
    expect(verifyToken(generateSessionToken(), hash)).toBe(false);
    expect(verifyToken(token, hash.slice(0, 10))).toBe(false);
    expect(verifyToken(token, 'z'.repeat(64))).toBe(false);
    expect(verifyToken('', hash)).toBe(false);
    expect(verifyToken(token, '')).toBe(false);
  });

  it('normalizeDisplayName strips control/zero-width chars, trims, and lowercases', () => {
    expect(normalizeDisplayName('  \u0000AaRaV\u200B\uFEFF  ')).toBe('aarav');
  });
});

describe('loadConfig', () => {
  it('returns exact defaults on empty env', () => {
    const cfg = loadConfig({});
    expect(cfg).toEqual({
      host: '0.0.0.0',
      port: 3000,
      nodeEnv: 'development',
      logLevel: 'info',
      roomTtlMs: DEFAULT_ROOM_TTL_MS,
      emptyRoomTtlMs: DEFAULT_EMPTY_ROOM_TTL_MS,
      janitorIntervalMs: DEFAULT_JANITOR_INTERVAL_MS,
      hostDisconnectPauseMs: DEFAULT_HOST_DISCONNECT_PAUSE_MS,
      maxRooms: DEFAULT_MAX_ROOMS,
      maxConnections: DEFAULT_MAX_CONNECTIONS,
      socketPingIntervalMs: SOCKET_PING_INTERVAL_MS,
      socketPingTimeoutMs: SOCKET_PING_TIMEOUT_MS,
      trustProxy: false,
      corsOrigin: '',
      demoAccessId: '',
      demoAccessCode: '',
      tlsCertPath: '',
      tlsKeyPath: '',
    });
  });

  it('parses valid overrides', () => {
    const cfg = loadConfig({
      HOST: '127.0.0.1',
      PORT: '8080',
      NODE_ENV: 'production',
      LOG_LEVEL: 'warn',
      ROOM_TTL_MS: '60000',
      JANITOR_INTERVAL_MS: '10000',
      HOST_DISCONNECT_PAUSE_MS: '5000',
      CORS_ORIGIN: 'https://example.com',
      TLS_CERT_PATH: '/tmp/cert.pem',
      TLS_KEY_PATH: '/tmp/key.pem',
    });
    expect(cfg.port).toBe(8080);
    expect(cfg.nodeEnv).toBe('production');
    expect(cfg.tlsCertPath).toBe('/tmp/cert.pem');
    expect(cfg.tlsKeyPath).toBe('/tmp/key.pem');
  });

  it('falls back to defaults on empty or whitespace-only env strings', () => {
    const cfg = loadConfig({
      HOST: '   ',
      PORT: '   ',
      NODE_ENV: '',
      LOG_LEVEL: '  ',
      ROOM_TTL_MS: '   ',
      JANITOR_INTERVAL_MS: '',
      HOST_DISCONNECT_PAUSE_MS: ' ',
      CORS_ORIGIN: '   ',
      TLS_CERT_PATH: '  ',
      TLS_KEY_PATH: '   ',
    });
    expect(cfg.host).toBe('0.0.0.0');
    expect(cfg.port).toBe(3000);
    expect(cfg.nodeEnv).toBe('development');
    expect(cfg.logLevel).toBe('info');
    expect(cfg.roomTtlMs).toBe(DEFAULT_ROOM_TTL_MS);
    expect(cfg.janitorIntervalMs).toBe(DEFAULT_JANITOR_INTERVAL_MS);
    expect(cfg.hostDisconnectPauseMs).toBe(DEFAULT_HOST_DISCONNECT_PAUSE_MS);
    expect(cfg.corsOrigin).toBe('');
    expect(cfg.tlsCertPath).toBe('');
    expect(cfg.tlsKeyPath).toBe('');
  });

  it('rejects invalid port, log level, negative TTL, or half-configured TLS', () => {
    expect(() => loadConfig({ PORT: '70000' })).toThrow();
    expect(() => loadConfig({ PORT: 'abc' })).toThrow();
    expect(() => loadConfig({ LOG_LEVEL: 'verbose' })).toThrow();
    expect(() => loadConfig({ ROOM_TTL_MS: '-1' })).toThrow();
    expect(() => loadConfig({ TLS_CERT_PATH: '/tmp/cert.pem' })).toThrow();
    expect(() => loadConfig({ TLS_KEY_PATH: '/tmp/key.pem' })).toThrow();
  });
});

describe('InMemoryRoomStore', () => {
  it('supports create, case-insensitive get, roomCode normalization, save, delete, and count', () => {
    let now = 1_000;
    const store = new InMemoryRoomStore(() => now);
    const room = makeRoom('mk7pz', now);

    expect(store.count()).toBe(0);
    store.create(room);
    expect(room.roomCode).toBe('MK7PZ');
    expect(store.count()).toBe(1);
    expect(store.get('mk7pz')).toBe(room);
    expect(() => store.create(makeRoom('mk7pz', now))).toThrow();

    now = 5_000;
    room.roomCode = 'mk7pz';
    store.save(room);
    expect(store.get('MK7PZ')?.updatedAt).toBe(5_000);
    expect(store.get('MK7PZ')?.roomCode).toBe('MK7PZ');

    expect(store.delete('mk7pz')).toBe(true);
    expect(store.delete('mk7pz')).toBe(false);
    expect(store.count()).toBe(0);
  });

  it('listExpired returns strictly rooms where nowMs - updatedAt > ttlMs', () => {
    const store = new InMemoryRoomStore(() => 0);
    store.create(makeRoom('AAAAA', 1_000));
    store.create(makeRoom('BBBBB', 2_000));
    store.create(makeRoom('CCCCC', 2_001));

    const expired = store.listExpired(12_000, 10_000);
    expect(expired.map((r) => r.roomCode)).toEqual(['AAAAA']);
  });
});

describe('RateLimiter', () => {
  it('allows 10 killer_select events per 2s and rejects the 11th', () => {
    const now = 1_000;
    const limiter = new RateLimiter(() => now);
    for (let i = 0; i < 10; i++) {
      expect(limiter.consume('sock-1', 'killer_select')).toBe(true);
    }
    expect(limiter.consume('sock-1', 'killer_select')).toBe(false);
  });

  it('allows 5 default events per 2s and rejects the 6th', () => {
    const now = 1_000;
    const limiter = new RateLimiter(() => now);
    for (let i = 0; i < 5; i++) {
      expect(limiter.consume('sock-1')).toBe(true);
    }
    expect(limiter.consume('sock-1')).toBe(false);
  });

  it('isolates buckets per socket and per bucket type', () => {
    const limiter = new RateLimiter(() => 1_000);
    for (let i = 0; i < 5; i++) {
      expect(limiter.consume('sock-a', 'default')).toBe(true);
    }
    expect(limiter.consume('sock-a', 'default')).toBe(false);
    expect(limiter.consume('sock-a', 'killer_select')).toBe(true);
    expect(limiter.consume('sock-b', 'default')).toBe(true);
  });

  it('refills tokens proportionally over time and caps at capacity after 2000ms', () => {
    let now = 1_000;
    const limiter = new RateLimiter(() => now);
    for (let i = 0; i < 5; i++) {
      expect(limiter.consume('sock-1', 'default')).toBe(true);
    }
    expect(limiter.consume('sock-1', 'default')).toBe(false);

    // 400ms refills 1 token for 5/2000ms
    now += 400;
    expect(limiter.consume('sock-1', 'default')).toBe(true);
    expect(limiter.consume('sock-1', 'default')).toBe(false);

    // Full refill after well over 2000ms caps at 5
    now += 10_000;
    for (let i = 0; i < 5; i++) {
      expect(limiter.consume('sock-1', 'default')).toBe(true);
    }
    expect(limiter.consume('sock-1', 'default')).toBe(false);
  });

  it('cleanup removes stored state for disconnected sockets', () => {
    const limiter = new RateLimiter(() => 1_000);
    for (let i = 0; i < 5; i++) {
      limiter.consume('sock-1', 'default');
    }
    limiter.consume('sock-1', 'killer_select');
    limiter.consume('sock-2', 'default');
    expect(limiter.size()).toBe(2);

    limiter.cleanup('sock-1');
    expect(limiter.size()).toBe(1);
    expect(limiter.consume('sock-1', 'default')).toBe(true);
  });
});
