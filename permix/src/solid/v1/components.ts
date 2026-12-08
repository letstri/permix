import type { JSX } from 'solid-js-v1'
import {
  createComponent,
  createMemo,
  createRenderEffect,
  createSignal,
  onCleanup,
  onMount,
  untrack,
} from 'solid-js-v1'
import { isServer } from 'solid-js-v1/web'

import type {
  CheckArgs,
  CheckDataProps,
  DataAtPath,
  Definition,
  DehydratedState,
  Permix,
  RulesPaths,
} from '../../core'
import { createPermix } from '../../core'
import type { PermixContext, PermixTypeSource } from './hooks'
import { Context, usePermix, usePermixContext } from './hooks'

// No JSX here: the published build has no Solid compiler pass, and
// `solid-js/jsx-runtime` exports neither `jsx` nor `Fragment` at runtime.

function createPermixContext<D extends Definition>(
  permix: Permix<D>
): PermixContext<D> {
  // `renderToString` is a single pass that never runs `onCleanup`, so a
  // subscription on the server would leak one listener per request.
  if (isServer) {
    return {
      permix,
      get isReady() {
        return permix.getSnapshot().isReady
      },
      get rules() {
        return permix.getSnapshot().rules
      },
    }
  }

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

function provide(
  value: PermixContext<any>,
  props: { children: JSX.Element }
): JSX.Element {
  return createComponent(Context.Provider, {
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

  // Track only `state`: `hydrate()` runs user hooks, and re-hydrating when a
  // signal they read changes would wipe rules set by `setup()`.
  createRenderEffect(() => {
    const state = props.state
    untrack(() => {
      // Rules from `setup()` win: once the instance is ready, a new `state`
      // would only replace its function rules with dehydrated booleans.
      if (!context.permix.isReady()) {
        context.permix.hydrate(state)
      }
    })
  })

  // The server always renders `state` (it can't know what the browser set
  // up), so when the instance is already set up, the first render still uses
  // `state` from a render-local instance to match the server markup, and the
  // provider's instance stays untouched. Once mounted, the subtree switches to
  // the provider's instance and its `setup()` rules. Solid 1 has no public
  // hydration flag, so client-only renders take this branch too.
  if (context.permix.isReady()) {
    const local = createPermix<D>()
    local.hydrate(untrack(() => props.state))
    const [mounted, setMounted] = createSignal(false)
    onMount(() => {
      setMounted(true)
    })
    return provide(
      switchContext(mounted, context, createPermixContext(local)),
      props
    )
  }

  // Re-provide the same context so the component tree (and with it Solid's
  // hydration keys) matches the server render, which adds a provider here.
  return provide(context, props)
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
    const hasPermission = createMemo(() =>
      context.check(...([props.path, data()] as unknown as CheckArgs<D>))
    )
    const allowed = createMemo(() => hasPermission() !== Boolean(props.reverse))

    // Solid inserts a returned accessor reactively, like a JSX expression.
    return createMemo(() =>
      allowed() ? props.children : (props.otherwise ?? null)
    ) as unknown as JSX.Element
  }

  return {
    Check,
  }
}
