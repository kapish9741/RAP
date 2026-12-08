import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Installable PWA with our own service worker for push (injectManifest), architecture §11.
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: {
        name: 'Roadside Mechanic',
        short_name: 'Mechanic',
        description: 'Receive nearby roadside jobs, navigate and get paid.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#18181b',
        theme_color: '#18181b',
        lang: 'en-IN',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,woff2,png}'],
        // Loaded on demand (map screens, Hindi font); precaching them would cost a big 3G download.
        globIgnores: ['**/map-view-*', '**/noto-sans-devanagari-*'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  // Read VITE_* variables from the repo-root .env (only VITE_-prefixed ones reach the bundle).
  envDir: '../../',
  server: { port: 5174, strictPort: true },
  preview: { port: 4174, strictPort: true },
  build: { sourcemap: true, target: 'es2022' },
});
