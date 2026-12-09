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

// No JSX: no Solid compiler pass in the build, and `solid-js/jsx-runtime`
// exports neither `jsx` nor `Fragment` at runtime.

function createPermixContext<D extends Definition>(
  permix: Permix<D>
): PermixContext<D> {
  // `renderToString` never runs `onCleanup`: subscribing would leak a listener per request.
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
 * Provides Permix context to the Solid tree.
 * @link https://permix.letstri.dev/docs/integrations/solid
 */
export function PermixProvider<D extends Definition>(props: {
  children: JSX.Element
  permix: Permix<D>
}): JSX.Element {
  return provide(createPermixContext(props.permix), props)
}

/**
 * Restores dehydrated server permissions for the subtree. Browser: hydrates
 * the provider's instance until `setup()` runs, then ignores `state`. SSR:
 * render-local instance, so concurrent requests never share state. Type
 * `state` via `<PermixHydrate<Definition> state={...}>`.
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

  // Track only `state`: `hydrate()` runs user hooks; re-running on their signals would wipe `setup()` rules.
  createRenderEffect(() => {
    const state = props.state
    untrack(() => {
      // `setup()` rules win: re-hydrating would replace function rules with booleans.
      if (!context.permix.isReady()) {
        context.permix.hydrate(state)
      }
    })
  })

  // SSR always renders `state`. If already set up, the first render uses a
  // render-local `state` instance to match SSR markup (provider untouched),
  // then switches to the provider on mount. Solid 1 has no public hydration
  // flag, so client-only renders take this branch too.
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

  // Re-provide so the tree (and hydration keys) matches SSR's extra provider.
  return provide(context, props)
}

/** `live` once `useLive()`, else `initial`. */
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

// `D` defaults to `never` (like `usePermix`): missing type arg errors instead of an untyped `<Check>`.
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

    // Solid inserts a returned accessor reactively.
    return createMemo(() =>
      allowed() ? props.children : (props.otherwise ?? null)
    ) as unknown as JSX.Element
  }

  return {
    Check,
  }
}
