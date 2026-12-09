import { createContext, useContext } from 'solid-js-v1'

import type { Definition, Permix, Rules } from '../../core'
import { PermixNotReadyError } from '../../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
  isReady: boolean
  rules: Rules<T> | null
}

/** Type-only source of a definition: a core instance or a `$inferDefinition` helper. */
export type PermixTypeSource<T extends Definition> =
  | Pick<Permix<T>, 'getRules' | 'check'>
  | { readonly $inferDefinition: T }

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
 * `check` and `isReady` in a Solid component. Checks use the nearest
 * `<PermixProvider>` (or `<PermixHydrate>` in SSR); `permix` only types the
 * result. Without an importable instance: `usePermix<Definition>()`.
 * @link https://permix.letstri.dev/docs/integrations/solid
 */
// `T` defaults to `never`: untyped `usePermix()` rejects every path.
export function usePermix<T extends Definition = never>(
  _permix?: PermixTypeSource<T>
) {
  const context = usePermixContext() as PermixContext<T>

  // Reading `rules` keeps the caller reactive to `setup()`/`hydrate()`.
  const check: Permix<T>['check'] = (...args) => {
    if (!context.rules) {
      throw new PermixNotReadyError()
    }
    return context.permix.check(...args)
  }

  return { check, isReady: () => context.isReady }
}
