import type { ShallowRef } from 'vue'

import { shallowRef, triggerRef, useNuxtApp } from '#imports'
import { instances as definitions } from '#permix/instances'

import type { Definition, Permix } from '../../../core'
import { createPermix } from '../../../core'

export interface PermixAppState {
  /** One core instance per `shared/permix` definition, per Nuxt app (= per request during SSR). */
  instances: Record<string, Permix<Definition>>
  /**
   * Whether components may read permissions. Stays `false` during hydration of
   * a shared (cached / prerendered / SPA) page so the client markup matches the
   * permission-less server markup, then flips once the context is loaded.
   */
  visible: ShallowRef<boolean>
  /**
   * The page's HTML is shared between users, so the server renders it without
   * a context and leaves every check to the browser.
   */
  shared: boolean
  /**
   * Resolves once loading the context finished, set up or not. Instances that
   * were never set up deny every check.
   */
  resolved: Promise<void>
  /**
   * Why the latest load failed (resolving or fetching the context, or running
   * the rules with it). `null` after a successful load.
   */
  error: ShallowRef<Error | null>
  /** Set up every instance from a context and clear `error`. */
  apply: (context: unknown) => void
  /**
   * Finish loading without a context: every check denies, including the
   * instances a previous context had set up. Sets `error`.
   */
  fail: (error: unknown) => void
  /**
   * Re-fetch the context from the server, e.g. after login or logout. When a
   * newer refresh starts meanwhile, settles with that one instead.
   */
  refresh: () => Promise<void>
  /**
   * Resolves once the first load finished and no refresh is in flight, so the
   * latest context is in place.
   */
  settled: () => Promise<void>
  /** Bumped on every `apply()` so readers re-render. */
  version: ShallowRef<number>
}

const KEY = '_permix'

/** Same shape, every leaf `false`. */
function denyAll(rules: unknown): unknown {
  if (!rules || typeof rules !== 'object') {
    return false
  }
  return Object.fromEntries(
    Object.entries(rules).map(([key, value]) => [key, denyAll(value)])
  )
}

export function createPermixAppState(
  load: () => Promise<unknown>
): PermixAppState {
  const instances: Record<string, Permix<Definition>> = {}
  for (const name of Object.keys(definitions)) {
    instances[name] = createPermix<Definition>()
  }

  let markResolved!: () => void
  const resolved = new Promise<void>((resolve) => {
    markResolved = resolve
  })

  const version = shallowRef(0)
  // Only the latest `refresh()` may apply its context: an older, slower
  // response must not overwrite a newer one.
  let latestRefresh = 0
  let latest: Promise<void> | undefined

  // Settle with the latest refresh, not a superseded one (whose errors are
  // swallowed in `refresh()`).
  async function settleWith(run: Promise<void>): Promise<void> {
    await run
    if (latest && run !== latest) {
      await settleWith(latest)
    }
  }

  const state: PermixAppState = {
    instances,
    visible: shallowRef(false),
    shared: false,
    resolved,
    version,
    error: shallowRef(null),
    apply(context) {
      // Run every `rules()` before touching an instance: when one throws, no
      // instance is left on a mix of the old and the new context.
      const rules = Object.entries(definitions).map(
        ([name, definition]) => [name, definition.rules(context)] as const
      )
      for (const [name, value] of rules) {
        instances[name].setup(value)
      }
      state.error.value = null
      version.value++
      triggerRef(version)
      markResolved()
    },
    fail(error) {
      state.error.value =
        error instanceof Error
          ? error
          : new Error('[permix] Loading the permission context failed.', {
              cause: error,
            })
      if (version.value > 0) {
        // A previous context (e.g. the user before logout) must not survive.
        for (const permix of Object.values(instances)) {
          permix.setup(denyAll(permix.getRules()) as any)
        }
        version.value++
        triggerRef(version)
      }
      markResolved()
    },
    async refresh() {
      const id = ++latestRefresh
      const run = (async () => {
        try {
          const context = await load()
          if (id === latestRefresh) {
            state.apply(context)
          }
        } catch (error) {
          if (id === latestRefresh) {
            state.fail(error)
            throw error
          }
        }
      })()
      latest = run
      await settleWith(run)
    },
    async settled() {
      await resolved
      const current = latest
      await current?.catch(() => undefined)
      // A refresh started meanwhile: wait for it too.
      if (current !== latest) {
        await state.settled()
      }
    },
  }

  return state
}

export function providePermixAppState(nuxtApp: any, state: PermixAppState) {
  nuxtApp[KEY] = state
}

export function usePermixAppState(): PermixAppState {
  const state = useNuxtApp()[KEY] as PermixAppState | undefined
  if (!state) {
    throw new Error('[permix] The permix/nuxt plugin did not run.')
  }
  return state
}

/** The core instance of a `shared/permix` definition, or a helpful error. */
export function getInstance(
  state: PermixAppState,
  name: string
): Permix<Definition> {
  const permix = state.instances[name]
  if (!permix) {
    const available = Object.keys(state.instances)
    throw new Error(
      name === 'default'
        ? `[permix] No default instance. Create \`shared/permix.ts\` or pass an instance name (${available.join(', ') || 'none found'}).`
        : `[permix] Unknown instance "${name}". Available: ${available.join(', ') || 'none'}.`
    )
  }
  return permix
}
