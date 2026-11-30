import { computed } from 'vue'

import type { Definition, Permix } from '../core'
import { PermixNotReadyError } from '../core'
import { usePermixContext } from './context'

/**
 * Access Permix check and readiness state inside a Vue component.
 *
 * Checks run against the instance from the nearest `<PermixProvider>` (or
 * `<PermixHydrate>` during SSR); the `permix` argument only types the result.
 *
 * @link https://permix.letstri.dev/docs/integrations/vue
 */
export function usePermix<T extends Definition>(
  _permix: Pick<Permix<T>, 'getRules' | 'check'>
) {
  const context = usePermixContext<T>()

  // Reading `rules` keeps the caller reactive to `setup()`/`hydrate()`.
  const check: Permix<T>['check'] = (...args) => {
    if (!context.value.rules) {
      throw new PermixNotReadyError()
    }
    return context.value.permix.check(...args)
  }

  return { check, isReady: computed(() => context.value.isReady) }
}
