import { getRouteRules } from '#imports'

import type { PermixRequestState } from '../server/utils'
import type { PermixAppState } from './state'

/**
 * The context in the page payload and from the endpoint. `denied` when the
 * server failed to resolve it (`server/permix.ts` threw).
 */
export type PermixPayload = { context: unknown } | { denied: true }

/** Unwrap an endpoint response, rejecting a denied one. */
export function readPayload(payload: PermixPayload): unknown {
  if ('denied' in payload && payload.denied) {
    throw new Error(
      '[permix] The server failed to resolve the permission context (server/permix.ts), see the server logs.'
    )
  }
  return (payload as { context: unknown }).context
}

function hasSharedRule(rules: Record<string, any> | undefined): boolean {
  return Boolean(
    rules &&
    (rules.prerender ||
      rules.swr ||
      rules.isr ||
      rules.cache ||
      rules.ssr === false)
  )
}

/**
 * HTML of these routes is reused across users (cache, CDN, static files) or
 * rendered without a request, so it must not contain anyone's permissions.
 *
 * Reads Nitro's resolved rules from the event: the app-side manifest drops
 * `swr` / `cache` (it keeps only `payload: true` for them).
 */
export function isSharedRoute(event: any, path: string): boolean {
  return (
    hasSharedRule(event?.context?._nitro?.routeRules) ||
    hasSharedRule(getRouteRules({ path }))
  )
}

/**
 * `baseURL` + endpoint, absolute from the origin. A relative `baseURL` (`./`)
 * would resolve against the current page.
 */
export function resolveEndpointURL(baseURL: string, endpoint: string): string {
  const base = `/${baseURL.replaceAll(/^\.?\/+|\/+$/g, '')}`
  return `${base === '/' ? '' : base}/${endpoint.replace(/^\/+/, '')}`
}

/**
 * Server render: resolve the request context, unless the HTML is shared
 * between users, then leave permissions to the browser.
 */
export async function setupOnServer(
  nuxtApp: any,
  state: PermixAppState,
  { event, path, prerender }: { event: any; path: string; prerender: boolean }
): Promise<void> {
  if (prerender || isSharedRoute(event, path)) {
    state.shared = true
    nuxtApp.payload.permix = null
    return
  }

  // Fail closed instead of failing every page: checks deny, protected pages
  // get a 403, and the browser retries through the endpoint.
  const request = event.context.$permix as PermixRequestState
  const resolved = await request.tryContext()
  if (!resolved) {
    // Already logged by `tryContext()`.
    state.fail(new Error('[permix] Resolving the request context failed.'))
    nuxtApp.payload.permix = null
    return
  }

  try {
    state.apply(resolved.context)
  } catch (error) {
    console.error(
      '[permix] Running the `shared/permix` rules with the request context failed, denying every check.',
      error
    )
    state.fail(error)
    nuxtApp.payload.permix = null
    return
  }

  state.visible.value = true
  nuxtApp.payload.permix = {
    context: resolved.context,
  } satisfies PermixPayload
}

/**
 * Browser: reuse the server's context, or load it for shared pages and SPAs.
 */
export function setupOnClient(nuxtApp: any, state: PermixAppState): void {
  const payload = nuxtApp.payload.permix as
    | { context: unknown }
    | null
    | undefined

  if (payload && nuxtApp.payload.serverRendered) {
    // Server rendered this page for this user: same context, same markup.
    try {
      state.apply(payload.context)
    } catch (error) {
      console.error(
        '[permix] Running the `shared/permix` rules with the server context failed, denying every check.',
        error
      )
      state.fail(error)
    }
    state.visible.value = true
    return
  }

  // Shared page or SPA: load the context. Route middleware awaits
  // `state.resolved`; components only see permissions after hydration so the
  // first client render matches the permission-less server HTML.
  const loaded = state.refresh().catch((error: unknown) => {
    console.error('[permix] Failed to load the permission context', error)
  })
  const hydrated = nuxtApp.isHydrating
    ? new Promise<void>((resolve) => {
        nuxtApp.hooks.hookOnce('app:suspense:resolve', () => {
          resolve()
        })
      })
    : Promise.resolve()

  void Promise.all([loaded, hydrated]).then(() => {
    state.visible.value = true
    return undefined
  })
}
