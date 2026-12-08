import {
  defineNuxtPlugin,
  useRequestEvent,
  useRequestURL,
  useRuntimeConfig,
} from '#imports'

import type { PermixPayload } from './setup'
import { resolveEndpointURL, setupOnClient, setupOnServer } from './setup'
import { createPermixAppState, providePermixAppState } from './state'

export default defineNuxtPlugin({
  name: 'permix',
  async setup(nuxtApp: any) {
    const config = useRuntimeConfig()
    const { endpoint } = config.public.permix as { endpoint: string }
    const url = resolveEndpointURL(config.app.baseURL ?? '/', endpoint)

    const state = createPermixAppState(async () => {
      const response = await (globalThis as any).$fetch(url)
      return (response as PermixPayload).context
    })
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
