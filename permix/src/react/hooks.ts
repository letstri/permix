import * as React from 'react'

import type { Definition, Permix } from '../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
}

/**
 * Type-only source of a definition: a core instance or an adapter helper
 * (e.g. `createPermix()` from `permix/react-router` or `permix/next`).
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
 * `check` and `isReady` in a React component. Checks use the nearest
 * `<PermixProvider>` (or `<PermixHydrate>` in SSR); `permix` only types the
 * result. Without an importable instance: `usePermix<Definition>()`.
 * @link https://permix.letstri.dev/docs/integrations/react
 */
// `T` defaults to `never`: untyped `usePermix()` rejects every path.
export function usePermix<T extends Definition = never>(
  _permix?: PermixTypeSource<T>
) {
  const { permix: instance } = usePermixContext() as PermixContext<T>

  // `hydrate()` notifies during `PermixHydrate` render: defer to avoid cross-component updates.
  const subscribe = React.useCallback(
    (onChange: () => void) =>
      instance.subscribe(() => {
        queueMicrotask(onChange)
      }),
    [instance]
  )

  // Read per render (not a provider copy) so a parent `PermixHydrate` applies in the same pass (incl. SSR).
  const snapshot = React.useSyncExternalStore(
    subscribe,
    instance.getSnapshot,
    instance.getSnapshot
  )

  // `check` reads the instance live (handlers right after `setup()` needn't wait); `snapshot` only changes identity.
  const check: Permix<T>['check'] = React.useMemo(
    () =>
      (...args) =>
        instance.check(...args),
    // eslint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps
    [instance, snapshot]
  )

  return { check, isReady: snapshot.isReady }
}
