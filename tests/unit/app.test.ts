import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../packages/server/src/config.js';
import {
  PINO_REDACT_PATHS,
  buildServer,
  type BuiltServer,
} from '../../packages/server/src/app.js';

describe('Fastify app (T3.6)', () => {
  const tempDirs: string[] = [];
  const servers: BuiltServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop()!;
      await s.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function makeTempClientDist(): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mafia-client-dist-'));
    tempDirs.push(dir);
    mkdirSync(path.join(dir, 'assets'), { recursive: true });
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><body>MAFIA SPA</body></html>');
    writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log("mafia");');
    return dir;
  }

  it('includes all required Pino redaction paths', () => {
    const expected = [
      '*.sessionToken',
      '*.sessionTokenHash',
      '*.role',
      '*.killerSelections',
      '*.doctorSaves',
      '*.policeChecks',
      '*.votes',
    ];
    for (const p of expected) {
      expect(PINO_REDACT_PATHS).toContain(p);
    }
  });

  it('serves GET /health with security headers and live activeRooms count', async () => {
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const server = await buildServer({
      config,
      clientDistDir: path.join(os.tmpdir(), 'mafia-nonexistent-dir-xyz'),
    });
    servers.push(server);

    const res = await server.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    const csp = String(res.headers['content-security-policy'] ?? '');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data:");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).toContain("connect-src 'self' ws: wss:");
    // Plain-HTTP zero-internet LAN mode must not force browsers to upgrade HTTP/WS to HTTPS/WSS
    expect(csp).not.toContain('upgrade-insecure-requests');

    const body = res.json() as { status: string; uptimeSec: number; activeRooms: number };
    expect(body.status).toBe('ok');
    expect(typeof body.uptimeSec).toBe('number');
    expect(body.activeRooms).toBe(0);

    // Add a room and confirm activeRooms updates
    server.sessionManager.createRoom('Host', 'sock-1');
    const res2 = await server.app.inject({ method: 'GET', url: '/health' });
    expect((res2.json() as { activeRooms: number }).activeRooms).toBe(1);

    // Missing client dist gracefully returns 404 on unknown GET
    const notFound = await server.app.inject({ method: 'GET', url: '/missing' });
    expect(notFound.statusCode).toBe(404);
  });

  it('serves static assets, SPA fallback for deep links, and 404 for /socket.io or non-GET unknown routes', async () => {
    const distDir = makeTempClientDist();
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const server = await buildServer({ config, clientDistDir: distDir });
    servers.push(server);

    const indexRes = await server.app.inject({ method: 'GET', url: '/' });
    expect(indexRes.statusCode).toBe(200);
    expect(indexRes.body).toContain('MAFIA SPA');
    expect(indexRes.headers['cache-control']).toBe('no-store');

    const assetRes = await server.app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    expect(assetRes.statusCode).toBe(200);
    expect(assetRes.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const deepLink = await server.app.inject({ method: 'GET', url: '/room/MK7PZ?room=MK7PZ' });
    expect(deepLink.statusCode).toBe(200);
    expect(deepLink.body).toContain('MAFIA SPA');
    expect(deepLink.headers['cache-control']).toBe('no-store');

    const sioMiss = await server.app.inject({ method: 'GET', url: '/socket.io/not-a-spa-route' });
    expect(sioMiss.statusCode).toBe(404);

    const missingAsset = await server.app.inject({ method: 'GET', url: '/assets/missing-hash.js' });
    expect(missingAsset.statusCode).toBe(404);

    const missingAudio = await server.app.inject({ method: 'GET', url: '/audio/missing.mp3' });
    expect(missingAudio.statusCode).toBe(404);

    const postMiss = await server.app.inject({ method: 'POST', url: '/unknown' });
    expect(postMiss.statusCode).toBe(404);
  });

  it('wired janitor evicts idle rooms and updates /health activeRooms', async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      JANITOR_INTERVAL_MS: '25',
      ROOM_TTL_MS: '40',
    });
    const server = await buildServer({
      config,
      clientDistDir: path.join(os.tmpdir(), 'mafia-nonexistent-dir-xyz'),
    });
    servers.push(server);

    const created = server.sessionManager.createRoom('IdleHost', 'sock-idle');
    expect(server.roomStore.count()).toBe(1);
    created.room.updatedAt = Date.now() - 100;

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(server.roomStore.count()).toBe(0);

    const res = await server.app.inject({ method: 'GET', url: '/health' });
    expect((res.json() as { activeRooms: number }).activeRooms).toBe(0);
  });

  it('closes cleanly after listening on an ephemeral port', async () => {
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const server = await buildServer({
      config,
      clientDistDir: path.join(os.tmpdir(), 'mafia-nonexistent-dir-xyz'),
    });
    await server.app.listen({ host: '127.0.0.1', port: 0 });
    await server.close();
    // Idempotent second close
    await server.close();
  });
});
