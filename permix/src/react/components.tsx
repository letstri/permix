import * as React from 'react'

import type {
  CheckArgs,
  CheckDataProps,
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
 * In the browser it hydrates the provider's instance until `setup()` runs;
 * after that, `state` changes are ignored and `setup()` owns the rules. During
 * SSR it hydrates a render-local instance instead, so concurrent requests
 * never share state through a module-level instance.
 *
 * Pass the definition to type `state`: `<PermixHydrate<Definition> state={...}>`.
 *
 * @link https://permix.letstri.dev/docs/integrations/react
 */
export function PermixHydrate<D extends Definition = any>({
  children,
  state,
}: {
  children: React.ReactNode
  state: DehydratedState<D>
}) {
  const { permix } = usePermixContext()

  // Runs before children render so `check()` sees hydrated booleans on the first pass.
  const local = React.useMemo(() => {
    if (typeof window !== 'undefined') {
      // Rules from `setup()` win: once the instance is ready, a new `state`
      // would only replace its function rules with dehydrated booleans.
      if (!permix.isReady()) {
        permix.hydrate(state)
      }
      return null
    }
    const instance = createPermix<D>()
    instance.hydrate(state)
    return { permix: instance }
  }, [permix, state])

  return local ? (
    <Context.Provider value={local}>{children}</Context.Provider>
  ) : (
    children
  )
}

export type CheckProps<D extends Definition, P extends RulesPaths<D>> = {
  path: P
  children: React.ReactNode
  otherwise?: React.ReactNode
  reverse?: boolean
} & CheckDataProps<DataAtPath<D, P>>

export interface PermixComponents<D extends Definition> {
  Check: <P extends RulesPaths<D>>(props: CheckProps<D, P>) => React.ReactNode
}

// `D` defaults to `never`, like `usePermix`, so a missing type argument is an
// error instead of an untyped `<Check>`.
export function createComponents<D extends Definition = never>(
  permix?: PermixTypeSource<D>
): PermixComponents<D> {
  function Check<P extends RulesPaths<D>>(props: CheckProps<D, P>) {
    const { children, path, otherwise = null, reverse = false } = props
    const { data } = props as { data?: unknown }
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
