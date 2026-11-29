import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative paths keep the app deployable at https://<user>.github.io/<repo>/.
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/pagevoice-192.png', 'icons/pagevoice-512.png'],
      manifest: {
        name: 'PageVoice — Offline PDF Audiobooks',
        short_name: 'PageVoice',
        description: 'Your private, offline-first PDF audiobook library.',
        theme_color: '#101113',
        background_color: '#101113',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        icons: [
          { src: './icons/pagevoice-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: './icons/pagevoice-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest,woff2}'],
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024
      }
    })
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1800
  }
});
