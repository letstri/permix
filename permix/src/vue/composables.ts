import { computed } from 'vue'

import type { Definition, Permix } from '../core'
import { PermixNotReadyError } from '../core'
import { usePermixContext } from './context'

/**
 * `check` and `isReady` in a Vue component. Checks use the nearest
 * `<PermixProvider>` (or `<PermixHydrate>` in SSR); `permix` only types the result.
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
