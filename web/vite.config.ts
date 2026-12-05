import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icon-512.png', 'icon-192.png'],
      manifest: {
        name: 'Third Umpire',
        short_name: 'Third Umpire',
        description: 'Book box cricket and pickleball at Third Umpire, Panipat',
        theme_color: '#0a0a0c',
        background_color: '#0a0a0c',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: { navigateFallbackDenylist: [/^\/functions/] },
    }),
  ],
  server: {
    proxy: {
      '/rest': 'http://localhost:54321',
      '/auth': 'http://localhost:54321',
      '/functions': 'http://localhost:54321',
    },
  },
})
