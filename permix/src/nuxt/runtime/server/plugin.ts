import { createPermixRequestState } from './utils'

// Attach lazy request state early so the Vue SSR renderer (separate bundle)
// reaches it via `event.context`. Plain function: `defineNitroPlugin` is
// identity, and `#imports` breaks with Nitro auto-imports off.
export default function permixNitroPlugin(nitroApp: any): void {
  nitroApp.hooks.hook('request', (event: any) => {
    event.context.$permix ??= createPermixRequestState(event)
  })
}
