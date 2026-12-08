import type { PropType } from 'vue'

import { defineComponent } from '#imports'

import type { PermixInstanceName, PermixPath } from '../../define'
import { checkReactive } from './composables'
import { getInstance, usePermixAppState } from './state'

/** A path of any instance. Paths are not matched to `instance` by type. */
type AnyPermixPath = {
  [N in PermixInstanceName]: PermixPath<N>
}[PermixInstanceName]

/**
 * Render the default slot when the check passes, the `otherwise` slot when it
 * fails (or while permissions load). `path` and `instance` are typed from
 * `shared/permix`; a path the instance doesn't define denies and warns.
 *
 * @example
 * ```vue
 * <PermixCheck path="post.update" :data="post">
 *   <button>Edit</button>
 *   <template #otherwise>Read only</template>
 * </PermixCheck>
 * ```
 */
export const PermixCheck = defineComponent({
  name: 'PermixCheck',
  props: {
    path: { type: String as PropType<AnyPermixPath>, required: true },
    // oxlint-disable-next-line vue/require-default-prop -- `undefined` means "no data"
    data: { type: null as unknown as PropType<unknown>, required: false },
    // No `default`: the emitted declaration would pin the prop's type to the
    // instance names known when building the package (`'default'`) instead
    // of the app's. `undefined` means the default instance.
    // oxlint-disable-next-line vue/require-default-prop
    instance: { type: String as PropType<PermixInstanceName>, required: false },
    reverse: { type: Boolean, default: false },
  },
  setup(props, { slots }) {
    const state = usePermixAppState()

    return () => {
      // Resolved on every render so a changed `instance` prop takes effect.
      const allowed = checkReactive(
        state,
        getInstance(state, props.instance ?? 'default'),
        [props.path, props.data]
      )
      return (props.reverse ? !allowed : allowed)
        ? slots.default?.()
        : slots.otherwise?.()
    }
  },
})
