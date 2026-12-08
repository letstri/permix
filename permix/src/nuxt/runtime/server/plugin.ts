import { defineNitroPlugin } from '#imports'

import { createPermixRequestState } from './utils'

// Attach the lazy per-request state early so the Vue SSR renderer (a separate
// bundle) can reach the context resolver through `event.context`.
export default defineNitroPlugin((nitroApp: any) => {
  nitroApp.hooks.hook('request', (event: any) => {
    event.context.$permix ??= createPermixRequestState(event)
  })
})
