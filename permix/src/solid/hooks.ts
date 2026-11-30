import { createContext, useContext } from 'solid-js'

import type { Definition, Permix, Rules } from '../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
  isReady: boolean
  rules: Rules<T> | null
  /** Bumped on every `setup`/`hydrate`; the store merges `rules` in place. */
  version: number
}

export const Context = createContext<PermixContext<any>>(null!)

export function usePermixContext() {
  const context = useContext(Context)

  if (!context) {
    throw new Error(
      '[Permix]: Looks like you forgot to wrap your app with <PermixProvider>'
    )
  }

  return context
}

/**
 * Access Permix check and readiness state inside a Solid component.
 *
 * @link https://permix.letstri.dev/docs/integrations/solid
 */
export function usePermix<T extends Definition>(
  permix: Pick<Permix<T>, 'getRules' | 'check'>
) {
  const context = usePermixContext()

  // Reading `context.version` keeps the caller reactive to `setup()`.
  const check: Permix<T>['check'] = (...args) => {
    const instance =
      context.version >= 0 && context.permix.getRules()
        ? context.permix
        : permix
    return instance.check(...args)
  }

  return { check, isReady: () => context.isReady }
}
