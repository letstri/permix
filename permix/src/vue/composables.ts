import { computed } from 'vue'

import type { Definition, Permix } from '../core'
import { usePermixContext } from './context'

/**
 * Access Permix check and readiness state inside a Vue component.
 *
 * @link https://permix.letstri.dev/docs/integrations/vue
 */
export function usePermix<T extends Definition>(
  permix: Pick<Permix<T>, 'getRules' | 'check'>
) {
  const context = usePermixContext()

  // Reading `context.value.rules` keeps the caller reactive to `setup()`.
  const check: Permix<T>['check'] = (...args) =>
    (context.value.rules ? context.value.permix : permix).check(...args)

  return { check, isReady: computed(() => context.value.isReady) }
}
