import type { JSX } from '@solidjs/web'
import { isServer } from '@solidjs/web'
import {
  createComponent,
  createMemo,
  createRenderEffect,
  createSignal,
  isHydrating,
  onCleanup,
  onSettled,
} from 'solid-js'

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

// No JSX here: the published build has no Solid compiler pass, and
// `@solidjs/web/jsx-runtime` exports neither `jsx` nor `Fragment` at runtime.

function createPermixContext<D extends Definition>(
  permix: Permix<D>
): PermixContext<D> {
  // Solid 2 reads lag writes until the next flush, so the signal only tracks
  // changes and the values come straight from the instance. `ownedWrite`
  // allows `<PermixHydrate>` to trigger it while rendering.
  const [version, setVersion] = createSignal(0, { ownedWrite: true })

  // The server render is a single pass: skip the subscription, which would
  // write a signal on the server (deprecated in Solid 2).
  if (!isServer) {
    onCleanup(
      permix.subscribe(() => {
        setVersion((value) => value + 1)
      })
    )
  }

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
 * hydrates the provider's instance until `setup()` runs; after that, `state`
 * changes are ignored and `setup()` owns the rules. During SSR it uses a
 * render-local instance, so concurrent requests never share state through a
 * module-level instance.
 *
 * Pass the definition to type `state`: `<PermixHydrate<Definition> state={...}>`.
 *
 * @link https://permix.letstri.dev/docs/integrations/solid
 */
export function PermixHydrate<D extends Definition = any>(props: {
  children: JSX.Element
  state: DehydratedState<D>
}): JSX.Element {
  const context = usePermixContext()

  if (isServer) {
    const local = createPermix<D>()
    local.hydrate(props.state)

    return provide(createPermixContext(local), props)
  }

  createRenderEffect(
    () => props.state,
    (state) => {
      // Rules from `setup()` win: once the instance is ready, a new `state`
      // would only replace its function rules with dehydrated booleans.
      if (!context.permix.isReady()) {
        context.permix.hydrate(state)
      }
    }
  )

  // The server always renders `state` (it can't know what the browser set
  // up), so when the instance is already set up while hydrating, the
  // hydration pass still renders `state` from a render-local instance to match
  // the server markup, and the provider's instance stays untouched. Once
  // settled, the subtree switches to the provider's instance and its `setup()`
  // rules. Client-only renders never take this branch.
  if (context.permix.isReady() && isHydrating()) {
    const local = createPermix<D>()
    local.hydrate(props.state)
    const [settled, setSettled] = createSignal(false, { ownedWrite: true })
    onSettled(() => {
      setSettled(true)
    })
    return provide(
      switchContext(settled, context, createPermixContext(local)),
      props
    )
  }

  return createMemo(() => props.children) as unknown as JSX.Element
}

/** `live` once `useLive()` is `true`, `initial` before. */
function switchContext(
  useLive: () => boolean,
  live: PermixContext<any>,
  initial: PermixContext<any>
): PermixContext<any> {
  return {
    get permix() {
      return useLive() ? live.permix : initial.permix
    },
    get isReady() {
      return useLive() ? live.isReady : initial.isReady
    },
    get rules() {
      return useLive() ? live.rules : initial.rules
    },
  }
}

export type CheckProps<D extends Definition, P extends RulesPaths<D>> = {
  path: P
  children: JSX.Element
  otherwise?: JSX.Element
  reverse?: boolean
} & CheckDataProps<DataAtPath<D, P>>

export interface PermixComponents<D extends Definition> {
  Check: <P extends RulesPaths<D>>(props: CheckProps<D, P>) => JSX.Element
}

// `D` defaults to `never`, like `usePermix`, so a missing type argument is an
// error instead of an untyped `<Check>`.
export function createComponents<D extends Definition = never>(
  permix?: PermixTypeSource<D>
): PermixComponents<D> {
  function Check<P extends RulesPaths<D>>(
    props: CheckProps<D, P>
  ): JSX.Element {
    const context = usePermix(permix)
    const data = () => (props as { data?: unknown }).data
    const allowed = createMemo(
      () =>
        context.check(...([props.path, data()] as unknown as CheckArgs<D>)) !==
        Boolean(props.reverse)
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
