import { createContext, useContext } from 'solid-js-v1'

import type { Definition, Permix, Rules } from '../../core'
import { PermixNotReadyError } from '../../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
  isReady: boolean
  rules: Rules<T> | null
}

/**
 * Anything that carries a Permix definition type: a core instance, or an
 * adapter helper exposing `$inferDefinition`. Only its type is used.
 */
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
 * Access Permix check and readiness state inside a Solid component.
 *
 * Checks run against the instance from the nearest `<PermixProvider>` (or
 * `<PermixHydrate>` during SSR); the `permix` argument only types the result.
 * Pass the definition as a type argument instead when you have no instance or
 * helper to import, e.g. a server-only one: `usePermix<Definition>()`.
 *
 * @link https://permix.letstri.dev/docs/integrations/solid
 */
// `T` defaults to `never` so that `usePermix()` with neither an argument nor a
// type argument rejects every path instead of accepting any string.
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
