import { getRouteRules } from '#imports'

import type { PermixRequestState } from '../server/utils'
import type { PermixAppState } from './state'

/** Context from page payload or endpoint; `denied` if `server/permix.ts` threw. */
export type PermixPayload = { context: unknown } | { denied: true }

/** Unwrap an endpoint response; throws if denied. */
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
 * Route HTML reused across users (cache, CDN, static) or rendered without a
 * request: must hold no permissions. Reads Nitro's rules from the event since
 * the app manifest drops `swr`/`cache` (keeps only `payload: true`).
 */
export function isSharedRoute(event: any, path: string): boolean {
  return (
    hasSharedRule(event?.context?._nitro?.routeRules) ||
    hasSharedRule(getRouteRules({ path }))
  )
}

/** Origin-absolute `baseURL` + endpoint (relative `./` would resolve against the page). */
export function resolveEndpointURL(baseURL: string, endpoint: string): string {
  const base = `/${baseURL.replaceAll(/^\.?\/+|\/+$/g, '')}`
  return `${base === '/' ? '' : base}/${endpoint.replace(/^\/+/, '')}`
}

/** SSR: resolve the request context, unless HTML is shared (then browser decides). */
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

  // Fail closed, not the whole page: checks deny, protected pages 403, browser retries via endpoint.
  const request = event.context.$permix as PermixRequestState
  const resolved = await request.tryContext()
  if (!resolved) {
    // Logged by `tryContext()`.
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

/** Browser: reuse server context, or load it for shared pages and SPAs. */
export function setupOnClient(nuxtApp: any, state: PermixAppState): void {
  const payload = nuxtApp.payload.permix as
    | { context: unknown }
    | null
    | undefined

  if (payload && nuxtApp.payload.serverRendered) {
    // SSR for this user: same context, same markup.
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

  // Shared page or SPA: middleware awaits `state.resolved`; components see
  // permissions only after hydration to match permission-less SSR HTML.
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
