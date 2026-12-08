import { createPermixRequestState } from './utils'

// Attach the lazy per-request state early so the Vue SSR renderer (a separate
// bundle) can reach the context resolver through `event.context`.
//
// A plain function: `defineNitroPlugin` is an identity function, and importing
// it from `#imports` breaks when Nitro auto-imports are off.
export default function permixNitroPlugin(nitroApp: any): void {
  nitroApp.hooks.hook('request', (event: any) => {
    event.context.$permix ??= createPermixRequestState(event)
  })
}
