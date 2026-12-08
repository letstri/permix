export default defineNuxtConfig({
  modules: ['permix/nuxt'],
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  routeRules: {
    // HTML shared between users: permissions load in the browser.
    '/cached': { swr: 60 },
    '/static': { prerender: true },
  },
})
