import type { ShallowRef } from 'vue'

import { shallowRef, triggerRef, useNuxtApp } from '#imports'
import { instances as definitions } from '#permix/instances'

import type { Permix } from '../../../core'
import { createPermix } from '../../../core'

export interface PermixAppState {
  /** One core instance per `shared/permix` definition, per Nuxt app (= per request during SSR). */
  instances: Record<string, Permix<any>>
  /**
   * Whether components may read permissions. Stays `false` during hydration of
   * a shared (cached / prerendered / SPA) page so the client markup matches the
   * permission-less server markup, then flips once the context is loaded.
   */
  visible: ShallowRef<boolean>
  /** Resolves once the instances are set up with the request context. */
  resolved: Promise<void>
  /** Set up every instance from a context. */
  apply: (context: unknown) => void
  /** Re-fetch the context from the server, e.g. after login or logout. */
  refresh: () => Promise<void>
  /** Bumped on every `apply()` so readers re-render. */
  version: ShallowRef<number>
}

const KEY = '_permix'

export function createPermixAppState(
  load: () => Promise<unknown>
): PermixAppState {
  const instances: Record<string, Permix<any>> = {}
  for (const name of Object.keys(definitions)) {
    instances[name] = createPermix<any>()
  }

  let markResolved!: () => void
  const resolved = new Promise<void>((resolve) => {
    markResolved = resolve
  })

  const version = shallowRef(0)

  const state: PermixAppState = {
    instances,
    visible: shallowRef(false),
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
    async refresh() {
      try {
        state.apply(await load())
      } catch (error) {
        // Unblock route middleware; unset instances deny every check.
        markResolved()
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
