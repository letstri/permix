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
  /** Set up every instance from a context. */
  apply: (context: unknown) => void
  /** Finish loading without a context: every check denies. */
  fail: () => void
  /** Re-fetch the context from the server, e.g. after login or logout. */
  refresh: () => Promise<void>
  /** Bumped on every `apply()` so readers re-render. */
  version: ShallowRef<number>
}

const KEY = '_permix'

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

  const state: PermixAppState = {
    instances,
    visible: shallowRef(false),
    shared: false,
    resolved,
    version,
    apply(context) {
      for (const [name, definition] of Object.entries(definitions)) {
        instances[name].setup(definition.rules(context))
      }
      version.value++
      triggerRef(version)
      markResolved()
    },
    fail() {
      markResolved()
    },
    async refresh() {
      const id = ++latestRefresh
      try {
        const context = await load()
        if (id === latestRefresh) {
          state.apply(context)
        }
      } catch (error) {
        state.fail()
        throw error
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
