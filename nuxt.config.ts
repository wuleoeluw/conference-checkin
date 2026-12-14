// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  modules: ['@nuxt/eslint', '@vite-pwa/nuxt'],
  devtools: { enabled: true },
  app: {
    head: {
      title: '年度產業研討會',
      link: [{ rel: 'manifest', href: '/manifest.webmanifest' }],
      meta: [
        { name: 'theme-color', content: '#1f6f4a' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' }
      ]
    }
  },
  pwa: {
    registerType: 'autoUpdate',
    manifest: false,
    strategies: 'generateSW',
    generateSW: {
      navigateFallback: '/',
      globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
      runtimeCaching: [
        {
          urlPattern: /\/api\/(?:sessions|venues\/occupancy)$/,
          handler: 'StaleWhileRevalidate',
          options: {
            cacheName: 'conference-agenda-api',
            expiration: {
              maxEntries: 10,
              maxAgeSeconds: 60 * 60 * 24
            }
          }
        }
      ]
    }
  }
})
