import * as React from 'react'

import type {
  CheckArgs,
  DataAtPath,
  Definition,
  DehydratedState,
  Permix,
  RulesPaths,
} from '../core'
import { createPermix } from '../core'
import type { PermixContext, PermixTypeSource } from './hooks'
import { Context, usePermix, usePermixContext } from './hooks'

/**
 * Provides Permix context to the React component tree.
 *
 * @link https://permix.letstri.dev/docs/integrations/react
 */
export function PermixProvider<D extends Definition>({
  children,
  permix,
}: {
  children: React.ReactNode
  permix: Permix<D>
}) {
  const context = React.useMemo<PermixContext<D>>(() => ({ permix }), [permix])

  return <Context.Provider value={context}>{children}</Context.Provider>
}

/**
 * Restores dehydrated server permissions for the subtree.
 *
 * In the browser it hydrates the provider's instance. During SSR it hydrates a
 * render-local instance instead, so concurrent requests never share state
 * through a module-level instance.
 *
 * @link https://permix.letstri.dev/docs/integrations/react
 */
export function PermixHydrate({
  children,
  state,
}: {
  children: React.ReactNode
  state: DehydratedState<any>
}) {
  const { permix } = usePermixContext()

  // Runs before children render so `check()` sees hydrated booleans on the first pass.
  const local = React.useMemo(() => {
    if (typeof window !== 'undefined') {
      permix.hydrate(state)
      return null
    }
    const instance = createPermix<any>()
    instance.hydrate(state)
    return { permix: instance }
  }, [permix, state])

  return local ? (
    <Context.Provider value={local}>{children}</Context.Provider>
  ) : (
    children
  )
}

export interface CheckProps<D extends Definition, P extends RulesPaths<D>> {
  path: P
  data?: DataAtPath<D, P>[0]
  children: React.ReactNode
  otherwise?: React.ReactNode
  reverse?: boolean
}

export interface PermixComponents<D extends Definition> {
  Check: <P extends RulesPaths<D>>(props: CheckProps<D, P>) => React.ReactNode
}

// `D` defaults to `never`, like `usePermix`, so a missing type argument is an
// error instead of an untyped `<Check>`.
export function createComponents<D extends Definition = never>(
  permix?: PermixTypeSource<D>
): PermixComponents<D> {
  function Check<P extends RulesPaths<D>>({
    children,
    path,
    data,
    otherwise = null,
    reverse = false,
  }: CheckProps<D, P>) {
    const { check } = usePermix(permix)

    const hasPermission = check(...([path, data] as unknown as CheckArgs<D>))
    return reverse
      ? hasPermission
        ? otherwise
        : children
      : hasPermission
        ? children
        : otherwise
  }

  Check.displayName = 'Check'

  return {
    Check,
  }
}
