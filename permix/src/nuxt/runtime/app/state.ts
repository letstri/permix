import type { ShallowRef } from 'vue'

import { shallowRef, triggerRef, useNuxtApp } from '#imports'
import { instances as definitions } from '#permix/instances'

import type { Definition, Permix } from '../../../core'
import { createPermix } from '../../../core'

export interface PermixAppState {
  /** One core instance per `shared/permix` definition per Nuxt app (per request in SSR). */
  instances: Record<string, Permix<Definition>>
  /**
   * Components may read permissions. `false` while hydrating a shared
   * (cached/prerendered/SPA) page to match permission-less SSR markup; flips
   * once context loads.
   */
  visible: ShallowRef<boolean>
  /** HTML shared between users: SSR has no context, browser does all checks. */
  shared: boolean
  /** Resolves when context load finished, set up or not (unset instances deny). */
  resolved: Promise<void>
  /** Latest load failure (resolve/fetch context or run rules); `null` on success. */
  error: ShallowRef<Error | null>
  /** Set up all instances from a context; clears `error`. */
  apply: (context: unknown) => void
  /** Finish without context: all checks deny, even previously set up instances. Sets `error`. */
  fail: (error: unknown) => void
  /** Re-fetch context (e.g. after login/logout); settles with any newer refresh. */
  refresh: () => Promise<void>
  /** Resolves after first load with no refresh in flight (latest context applied). */
  settled: () => Promise<void>
  /** Bumped per `apply()` to re-render readers. */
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
  // Only the latest `refresh()` applies: a slower older response must not win.
  let latestRefresh = 0
  let latest: Promise<void> | undefined

  // Settle with the latest refresh; superseded ones' errors are swallowed.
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
      // Run all `rules()` first so a throw can't leave instances on mixed contexts.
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
        // Drop the previous context (e.g. user before logout).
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
      // Wait for a refresh started meanwhile.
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

/** Core instance of a `shared/permix` definition, or a helpful error. */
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
