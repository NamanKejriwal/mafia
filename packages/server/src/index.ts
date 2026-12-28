import { buildServer } from './app.js';
import { loadConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const server = await buildServer({ config });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    server.app.log.info({ signal }, 'Shutting down server gracefully');
    try {
      await server.close();
      process.exit(0);
    } catch (err) {
      server.app.log.error(
        { signal, errName: err instanceof Error ? err.name : 'UnknownError' },
        'Error during graceful shutdown',
      );
      process.exit(1);
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await server.app.listen({ host: config.host, port: config.port });
  server.app.log.info(
    { host: config.host, port: config.port, tls: config.tlsCertPath.length > 0 },
    'MAFIA server listening',
  );
}

main().catch((err: unknown) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
