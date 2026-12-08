import * as React from 'react'

import type { Definition, Permix } from '../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
}

/**
 * Anything that carries a Permix definition type: a core instance, or an
 * adapter helper such as `createPermix()` from `permix/react-router` or
 * `permix/next`. Only its type is used.
 */
export type PermixTypeSource<T extends Definition> =
  | Pick<Permix<T>, 'getRules' | 'check'>
  | { readonly $inferDefinition: T }

export const Context = React.createContext<PermixContext<any>>(null!)

export function usePermixContext() {
  const context = React.useContext(Context)

  if (!context) {
    throw new Error(
      '[Permix]: Looks like you forgot to wrap your app with <PermixProvider>'
    )
  }

  return context
}

/**
 * Access Permix check and readiness state inside a React component.
 *
 * Checks run against the instance from the nearest `<PermixProvider>` (or
 * `<PermixHydrate>` during SSR); the `permix` argument only types the result.
 * Pass the definition as a type argument instead when you have no instance or
 * helper to import, e.g. a server-only one: `usePermix<Definition>()`.
 *
 * @link https://permix.letstri.dev/docs/integrations/react
 */
// `T` defaults to `never` so that `usePermix()` with neither an argument nor a
// type argument rejects every path instead of accepting any string.
export function usePermix<T extends Definition = never>(
  _permix?: PermixTypeSource<T>
) {
  const { permix: instance } = usePermixContext() as PermixContext<T>

  // `hydrate()` notifies while `PermixHydrate` renders; defer to avoid
  // updating this component during another component's render.
  const subscribe = React.useCallback(
    (onChange: () => void) =>
      instance.subscribe(() => {
        queueMicrotask(onChange)
      }),
    [instance]
  )

  // Read the snapshot on every render instead of a provider copy, so a
  // `PermixHydrate` above this component applies in the same pass (incl. SSR).
  const snapshot = React.useSyncExternalStore(
    subscribe,
    instance.getSnapshot,
    instance.getSnapshot
  )

  // `check` reads the instance when called, so a handler that runs right after
  // `setup()` doesn't wait for the re-render; `snapshot` only changes its identity.
  const check: Permix<T>['check'] = React.useMemo(
    () =>
      (...args) =>
        instance.check(...args),
    // eslint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps
    [instance, snapshot]
  )

  return { check, isReady: snapshot.isReady }
}
