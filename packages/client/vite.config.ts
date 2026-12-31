import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function precompressHashedAssets(): Plugin {
  let outDir = '';
  return {
    name: 'mafia-precompress-hashed-assets',
    apply: 'build',
    configResolved(resolved) {
      outDir = path.resolve(resolved.root, resolved.build.outDir);
    },
    async closeBundle() {
      const assetsDir = path.join(outDir, 'assets');
      let entries: string[];
      try {
        entries = await readdir(assetsDir);
      } catch {
        return;
      }

      for (const name of entries) {
        if (!name.endsWith('.js') && !name.endsWith('.css')) {
          continue;
        }
        const filePath = path.join(assetsDir, name);
        const content = await readFile(filePath);
        const br = brotliCompressSync(content, {
          params: {
            [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
            [zlibConstants.BROTLI_PARAM_SIZE_HINT]: content.length,
          },
        });
        const gz = gzipSync(content, { level: 9 });
        await Promise.all([
          writeFile(`${filePath}.br`, br),
          writeFile(`${filePath}.gz`, gz),
        ]);
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/favicon-32.png',
        'icons/apple-touch-icon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/icon-maskable-512.png',
        'og-preview.png',
        'audio/*.mp3',
        'audio/funny/*.mp3',
      ],
      manifest: {
        name: 'MAFIA',
        short_name: 'MAFIA',
        description: 'Automated Godfather for face-to-face party play',
        theme_color: '#12110f',
        background_color: '#12110f',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,mp3,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/socket\.io/, /^\/health/],
      },
    }),
    precompressHashedAssets(),
  ],
  server: {
    port: 5173,
    proxy: {
      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true,
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
