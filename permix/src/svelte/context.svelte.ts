import { getContext, onDestroy, setContext, untrack } from 'svelte'

import type { Definition, Permix, Rules } from '../core'
import { PermixNotReadyError } from '../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
  isReady: boolean
  rules: Rules<T> | null
}

const PERMIX_CONTEXT_KEY = Symbol('svelte-permix')

/**
 * Provides Permix context to the Svelte component tree.
 *
 * Must be called during component initialization (inside `<PermixProvider>`).
 *
 * @link https://permix.letstri.dev/docs/integrations/svelte
 */
export function providePermix<T extends Definition>(
  source: Permix<T> | (() => Permix<T>)
): void {
  const getPermix = typeof source === 'function' ? source : () => source
  let permix = $state.raw(getPermix())
  let snapshot = $state.raw(permix.getSnapshot())

  const listen = (instance: Permix<T>) =>
    instance.subscribe(() => {
      snapshot = instance.getSnapshot()
    })

  // Subscribe right away (not in an effect) so a `<PermixHydrate>` below sees
  // its `hydrate()` reflected before its children render.
  let unsubscribe = listen(permix)

  setContext<PermixContext<T>>(PERMIX_CONTEXT_KEY, {
    get permix() {
      return permix
    },
    get isReady() {
      return snapshot.isReady
    },
    get rules() {
      return snapshot.rules
    },
  })

  if (typeof source === 'function') {
    // Follow a swapped instance (e.g. per user or tenant).
    $effect.pre(() => {
      const next = source()
      untrack(() => {
        if (next === permix) {
          return
        }
        unsubscribe()
        permix = next
        snapshot = next.getSnapshot()
        unsubscribe = listen(next)
      })
    })
  }

  onDestroy(() => {
    unsubscribe()
  })
}

export function usePermixContext<T extends Definition>(): PermixContext<T> {
  const context = getContext<PermixContext<T> | undefined>(PERMIX_CONTEXT_KEY)

  if (!context) {
    throw new Error(
      '[Permix]: Looks like you forgot to wrap your app with <PermixProvider>'
    )
  }

  return context
}

/**
 * Access Permix check and readiness state inside a Svelte component.
 *
 * Checks run against the instance from the nearest `<PermixProvider>` (or
 * `<PermixHydrate>` during SSR); the `permix` argument only types the result.
 *
 * @link https://permix.letstri.dev/docs/integrations/svelte
 */
export function usePermix<T extends Definition>(
  _permix: Pick<Permix<T>, 'getRules' | 'check'>
) {
  const context = usePermixContext<T>()

  // Reading `rules` keeps the caller reactive to `setup()`/`hydrate()`.
  const check: Permix<T>['check'] = (...args) => {
    if (!context.rules) {
      throw new PermixNotReadyError()
    }
    return context.permix.check(...args)
  }

  return {
    check,
    get isReady() {
      return context.isReady
    },
  }
}
