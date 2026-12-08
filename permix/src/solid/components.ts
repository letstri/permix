import type { JSX } from '@solidjs/web'
import { isServer } from '@solidjs/web'
import {
  createComponent,
  createMemo,
  createRenderEffect,
  createSignal,
  onCleanup,
} from 'solid-js'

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

// No JSX here: the published build has no Solid compiler pass, and
// `@solidjs/web/jsx-runtime` exports neither `jsx` nor `Fragment` at runtime.

function createPermixContext<D extends Definition>(
  permix: Permix<D>
): PermixContext<D> {
  // Solid 2 reads lag writes until the next flush, so the signal only tracks
  // changes and the values come straight from the instance. `ownedWrite`
  // allows `<PermixHydrate>` to trigger it while rendering.
  const [version, setVersion] = createSignal(0, { ownedWrite: true })

  onCleanup(
    permix.subscribe(() => {
      setVersion((value) => value + 1)
    })
  )

  return {
    permix,
    get isReady() {
      version()
      return permix.getSnapshot().isReady
    },
    get rules() {
      version()
      return permix.getSnapshot().rules
    },
  }
}

function provide(
  value: PermixContext<any>,
  props: { children: JSX.Element }
): JSX.Element {
  return createComponent(Context, {
    value,
    get children() {
      return props.children
    },
  })
}

/**
 * Provides Permix context to the Solid component tree.
 *
 * @link https://permix.letstri.dev/docs/integrations/solid
 */
export function PermixProvider<D extends Definition>(props: {
  children: JSX.Element
  permix: Permix<D>
}): JSX.Element {
  return provide(createPermixContext(props.permix), props)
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
}): JSX.Element {
  const context = usePermixContext()

  if (isServer) {
    const local = createPermix<any>()
    const localContext = createPermixContext(local)

    createRenderEffect(
      () => props.state,
      (state) => {
        local.hydrate(state)
      }
    )

    return provide(localContext, props)
  }

  createRenderEffect(
    () => props.state,
    (state) => {
      context.permix.hydrate(state)
    }
  )

  return createMemo(() => props.children) as unknown as JSX.Element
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
    const allowed = createMemo(
      () =>
        context.check(
          ...([props.path, props.data] as unknown as CheckArgs<D>)
        ) !== Boolean(props.reverse)
    )

    // Solid inserts a returned accessor reactively, like a JSX expression.
    return createMemo(() =>
      allowed() ? props.children : (props.otherwise ?? null)
    ) as unknown as JSX.Element
  }

  return {
    Check,
  }
}
