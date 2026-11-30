import type { JSX } from 'solid-js'
import {
  createMemo,
  createRenderEffect,
  createSignal,
  onCleanup,
} from 'solid-js'
import { isServer } from 'solid-js/web'

import type {
  CheckArgs,
  DataAtPath,
  Definition,
  DehydratedState,
  Permix,
  RulesPaths,
} from '../core'
import { createPermix } from '../core'
import type { PermixContext } from './hooks'
import { Context, usePermix, usePermixContext } from './hooks'

/**
 * Provides Permix context to the Solid component tree.
 *
 * @link https://permix.letstri.dev/docs/integrations/solid
 */
function createPermixContext<D extends Definition>(
  permix: Permix<D>
): PermixContext<D> {
  const [snapshot, setSnapshot] = createSignal(permix.getSnapshot())

  onCleanup(
    permix.subscribe(() => {
      setSnapshot(permix.getSnapshot())
    })
  )

  return {
    permix,
    get isReady() {
      return snapshot().isReady
    },
    get rules() {
      return snapshot().rules
    },
  }
}

export function PermixProvider<D extends Definition>(props: {
  children: JSX.Element
  permix: Permix<D>
}): JSX.Element {
  const context = createPermixContext(props.permix)

  return <Context.Provider value={context}>{props.children}</Context.Provider>
}

/**
 * Restores dehydrated server permissions for the subtree. In the browser it
 * hydrates the provider's instance; during SSR it uses a render-local one, so
 * concurrent requests never share state through a module-level instance.
 *
 * @link https://permix.letstri.dev/docs/integrations/solid
 */
export function PermixHydrate(props: {
  children: JSX.Element
  state: DehydratedState<any>
}) {
  const context = usePermixContext()

  if (isServer) {
    const local = createPermix<any>()
    local.hydrate(props.state)
    const localContext = createPermixContext(local)

    return (
      <Context.Provider value={localContext}>{props.children}</Context.Provider>
    )
  }

  createRenderEffect(() => {
    context.permix.hydrate(props.state)
  })

  return props.children
}

export interface CheckProps<D extends Definition, P extends RulesPaths<D>> {
  path: P
  data?: DataAtPath<D, P>[0]
  children: JSX.Element
  otherwise?: JSX.Element
  reverse?: boolean
}

export interface PermixComponents<D extends Definition> {
  Check: <P extends RulesPaths<D>>(props: CheckProps<D, P>) => JSX.Element
}

export function createComponents<D extends Definition>(
  permix: Pick<Permix<D>, 'getRules' | 'check'>
): PermixComponents<D> {
  function Check<P extends RulesPaths<D>>(
    props: CheckProps<D, P>
  ): JSX.Element {
    const context = usePermix(permix)
    const hasPermission = createMemo(() =>
      context.check(...([props.path, props.data] as unknown as CheckArgs<D>))
    )

    return (
      <>
        {props.reverse
          ? hasPermission()
            ? props.otherwise || null
            : props.children
          : hasPermission()
            ? props.children
            : props.otherwise || null}
      </>
    )
  }

  return {
    Check,
  }
}
