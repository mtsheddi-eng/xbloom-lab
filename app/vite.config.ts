import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE: '/xbloom-lab/' on GitHub Pages, '/' elsewhere (set XBL_BASE at build time)
const BASE = process.env.XBL_BASE ?? '/';

export default defineConfig({
  base: BASE,
  // libraries in their own files: an app update re-downloads only our code, not React or Supabase
  build: { assetsInlineLimit: 6144, rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom'], supabase: ['@supabase/supabase-js'] } } } },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'icons/*.png', 'brand/*.png'],
      manifest: {
        name: 'xBloom Lab',
        short_name: 'xBloom Lab',
        description: 'مختبر الإكسبلوم — مكتبة وصفات القهوة المنزلية',
        lang: 'ar', dir: 'rtl',
        start_url: `${BASE}#/home`, scope: BASE, id: BASE, display: 'standalone', orientation: 'portrait',
        background_color: '#F8F5EF', theme_color: '#F8F5EF',
        icons: [
          { src: `${BASE}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${BASE}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${BASE}icons/icon-1024.png`, sizes: '1024x1024', type: 'image/png', purpose: 'any' },
          { src: `${BASE}icons/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        importScripts: ['push-sw.js'],
        navigateFallback: `${BASE}index.html`,
        globPatterns: ['**/*.{js,css,html,png,ico,svg,woff2}'],
        globIgnores: ['**/assets/*.svg'], // flags: cached on first view instead of precached
        // never cache API/auth responses in the service worker (avoids leaking data between users)
        navigateFallbackDenylist: [/^\/rest\//, /^\/auth\//],
        runtimeCaching: [
          { urlPattern: /\/assets\/[a-z]{2}-[\w-]+\.svg$/i, handler: 'CacheFirst', options: { cacheName: 'flags', expiration: { maxEntries: 60 } } },
          { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i, handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 20, maxAgeSeconds: 31536000 }, cacheableResponse: { statuses: [0, 200] } } },
        ],
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts'] },
} as never);
