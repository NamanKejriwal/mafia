import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const demoDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(demoDir, '..');
const clientSrcDir = path.resolve(rootDir, 'packages/client/src');
const mockSocketPath = path.resolve(demoDir, 'src/mockSocketClient.ts');

function mockSocketPlugin(): Plugin {
  return {
    name: 'mafia-demo-mock-socket',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer) return null;
      const normalizedImporter = importer.replaceAll('\\', '/');
      const normalizedClientSrc = clientSrcDir.replaceAll('\\', '/');
      if (!normalizedImporter.startsWith(normalizedClientSrc)) {
        return null;
      }
      if (
        source === './net/socketClient.js' ||
        source === '../net/socketClient.js' ||
        source === './socketClient.js' ||
        source.endsWith('/net/socketClient.js') ||
        source.endsWith('/net/socketClient.ts') ||
        source.endsWith('/net/socketClient')
      ) {
        return mockSocketPath;
      }
      return null;
    },
  };
}

export default defineConfig({
  root: demoDir,
  publicDir: path.resolve(rootDir, 'packages/client/public'),
  plugins: [mockSocketPlugin(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@mafia/shared': path.resolve(rootDir, 'packages/shared/src/index.ts'),
    },
  },
  server: {
    port: 5174,
    host: true,
    fs: {
      allow: [rootDir],
    },
  },
  build: {
    outDir: path.resolve(demoDir, 'dist'),
    emptyOutDir: true,
  },
});
