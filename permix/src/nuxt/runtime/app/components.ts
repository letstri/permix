import type { PropType } from 'vue'

import { defineComponent } from '#imports'

import { checkReactive } from './composables'
import { getInstance, usePermixAppState } from './state'

/**
 * Render the default slot when the check passes, the `otherwise` slot when it
 * fails (or while permissions load).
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
    path: { type: String, required: true },
    // oxlint-disable-next-line vue/require-default-prop -- `undefined` means "no data"
    data: { type: null as unknown as PropType<unknown>, required: false },
    instance: { type: String, default: 'default' },
    reverse: { type: Boolean, default: false },
  },
  setup(props, { slots }) {
    const state = usePermixAppState()

    return () => {
      // Resolved on every render so a changed `instance` prop takes effect.
      const allowed = checkReactive(state, getInstance(state, props.instance), [
        props.path,
        props.data,
      ])
      return (props.reverse ? !allowed : allowed)
        ? slots.default?.()
        : slots.otherwise?.()
    }
  },
})
