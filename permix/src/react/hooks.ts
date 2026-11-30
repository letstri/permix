import * as React from 'react'

import type { Definition, Permix, Rules } from '../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
  isReady: boolean
}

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
 * @link https://permix.letstri.dev/docs/integrations/react
 */
export function usePermix<T extends Definition>(
  permix: Pick<Permix<T>, 'getRules' | 'check'>
) {
  const { permix: instance, isReady } = usePermixContext()

  // `hydrate()` fires `setup` while `PermixHydrate` renders; defer to avoid
  // updating this component during another component's render.
  const subscribe = React.useCallback(
    (onChange: () => void) =>
      instance.hook('setup', () => {
        queueMicrotask(onChange)
      }),
    [instance]
  )
  const getRules = React.useCallback(
    () => (instance.getRules() ?? permix.getRules()) as Rules<T> | null,
    [instance, permix]
  )

  // Read rules from the instance on every render instead of a provider snapshot,
  // so a `PermixHydrate` above this component applies in the same pass (incl. SSR).
  const rules = React.useSyncExternalStore(subscribe, getRules, getRules)

  // `check` reads the instance when called, so a handler that runs right after
  // `setup()` doesn't wait for the re-render; `rules` only changes its identity.
  // Going through `.check()` keeps the instance's `check` hook firing.
  const check: Permix<T>['check'] = React.useMemo(
    () =>
      (...args) =>
        ((instance.getRules() ? instance : permix) as Permix<T>).check(...args),
    // eslint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps
    [instance, permix, rules]
  )

  return { check, isReady }
}
