import type { PropType, SetupContext, SlotsType, VNode } from 'vue'
import { defineComponent, onMounted, shallowRef, watch } from 'vue'

import type {
  CheckArgs,
  CheckDataProps,
  DataAtPath,
  Definition,
  DehydratedState,
  Permix,
  RulesPaths,
  SpecialPath,
} from '../core'
import { createPermix } from '../core'
import { usePermix } from './composables'
import { providePermixContext, usePermixContext } from './context'

/**
 * Provides Permix context to the Vue tree.
 * @link https://permix.letstri.dev/docs/integrations/vue
 */
export const PermixProvider = defineComponent({
  name: 'PermixProvider',
  props: {
    permix: {
      type: Object as PropType<Permix<any>>,
      required: true,
    },
  },
  setup(props, { slots }) {
    providePermixContext(() => props.permix)

    return () => slots.default?.()
  },
})

/** Action path or `~any`/`~all` token. */
export type CheckPath<D extends Definition> = RulesPaths<D> | SpecialPath<D>

/**
 * Distributes over `P` so each path keeps its own `data` rule: `~any` takes
 * none, a `required: true` action needs it.
 */
export type CheckProps<
  D extends Definition,
  P extends CheckPath<D> = CheckPath<D>,
> = P extends unknown
  ? {
      path: P
      reverse?: boolean
    } & CheckDataProps<DataAtPath<D, P>>
  : never

type CheckContext = SetupContext<
  any,
  SlotsType<{
    default: void
    otherwise?: void
  }>
>

export interface PermixComponents<D extends Definition> {
  Check: <P extends CheckPath<D>>(
    props: CheckProps<D, P>,
    context: CheckContext
  ) => VNode | VNode[] | undefined
}

/**
 * Restores dehydrated server permissions for the subtree. Browser: hydrates
 * the provider's instance until `setup()` runs, then ignores `state`. SSR:
 * render-local instance.
 * @link https://permix.letstri.dev/docs/integrations/vue
 */
export const PermixHydrate = defineComponent({
  name: 'PermixHydrate',
  props: {
    state: {
      type: Object as PropType<DehydratedState<any>>,
      required: true,
    },
  },
  setup(props, { slots }) {
    // SSR: render-local instance so concurrent requests never share state.
    if (typeof window === 'undefined') {
      const local = createPermix<any>()
      local.hydrate(props.state)
      providePermixContext(local)
      return () => slots.default?.()
    }

    const context = usePermixContext()

    // `setup()` rules win: re-hydrating would replace function rules with booleans.
    const hydrate = (permix: Permix<any>) => {
      if (!permix.isReady()) {
        permix.hydrate(props.state)
      }
    }

    // Also when the provider instance swaps, even with unchanged `state`.
    hydrate(context.value.permix)
    watch([() => props.state, () => context.value.permix], ([, permix]) => {
      hydrate(permix)
    })

    // SSR always renders `state`. If already set up, the first render uses a
    // local `state` instance to match SSR markup (provider untouched), then
    // switches to the provider on mount.
    if (context.value.permix.isReady()) {
      const local = createPermix<any>()
      local.hydrate(props.state)
      const mounted = shallowRef(false)
      onMounted(() => {
        mounted.value = true
      })
      providePermixContext(() => (mounted.value ? context.value.permix : local))
    }

    return () => slots.default?.()
  },
})

export function createComponents<D extends Definition>(
  permix: Pick<Permix<D>, 'getRules' | 'check'>
): PermixComponents<D> {
  function Check<P extends CheckPath<D>>(
    props: CheckProps<D, P>,
    context: CheckContext
  ) {
    const { check } = usePermix(permix)
    const { data } = props as { data?: unknown }

    const hasPermission = check(
      ...([props.path, data] as unknown as CheckArgs<D>)
    )
    return props.reverse
      ? hasPermission
        ? context.slots.otherwise?.()
        : context.slots.default?.()
      : hasPermission
        ? context.slots.default?.()
        : context.slots.otherwise?.()
  }

  Check.inheritAttrs = false
  Check.props = {
    path: {
      type: String,
      required: true,
    },
    data: {
      required: false,
    },
    reverse: {
      type: Boolean,
      required: false,
      default: false,
    },
  }

  return {
    Check,
  }
}
