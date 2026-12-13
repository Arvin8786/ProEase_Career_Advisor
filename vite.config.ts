import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'deployment-version',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: JSON.stringify({ build: process.env.GITHUB_SHA || process.env.PROEASE_BUILD_ID || new Date().toISOString() }),
          });
        },
      },
      VitePWA({
        injectRegister: false,
        registerType: 'prompt',
        includeAssets: ['icons/*.png'],
        manifest: {
          id: './',
          name: 'ProEase Career Advisor',
          short_name: 'ProEase',
          description: 'Career documents, records and interview practice in one workspace. A proud product of ProEase Labs.',
          start_url: './',
          scope: './',
          display: 'standalone',
          background_color: '#f7f8f6',
          theme_color: '#08221d',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          clientsClaim: true,
          skipWaiting: false,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,mjs,css,html,png,woff2}', 'version.json'],
          navigateFallbackDenylist: [/^\/api\//, /\/__\/auth\//],
          // No runtime caches: authentication, API responses and user data
          // must never enter the service worker's application-shell cache.
          runtimeCaching: [],
        },
      }),
    ],
    optimizeDeps: {
      include: ['react-signature-canvas', 'trim-canvas'],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
