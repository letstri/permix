import {
  defineNuxtPlugin,
  useRequestEvent,
  useRequestURL,
  useRuntimeConfig,
} from '#imports'
import { endpoint } from '#permix/config'

import type { PermixPayload } from './setup'
import {
  readPayload,
  resolveEndpointURL,
  setupOnClient,
  setupOnServer,
} from './setup'
import { createPermixAppState, providePermixAppState } from './state'

export default defineNuxtPlugin({
  name: 'permix',
  async setup(nuxtApp: any) {
    // `app.baseURL` may change at runtime (`NUXT_APP_BASE_URL`), and Nitro
    // mounts its routes under it. The endpoint itself is fixed at build time.
    const url = resolveEndpointURL(
      useRuntimeConfig().app.baseURL ?? '/',
      endpoint
    )

    const state = createPermixAppState(async () =>
      readPayload((await (globalThis as any).$fetch(url)) as PermixPayload)
    )
    providePermixAppState(nuxtApp, state)

    if (import.meta.server) {
      await setupOnServer(nuxtApp, state, {
        event: useRequestEvent(),
        path: useRequestURL().pathname,
        prerender: Boolean(import.meta.prerender),
      })
    } else {
      setupOnClient(nuxtApp, state)
    }
  },
})
