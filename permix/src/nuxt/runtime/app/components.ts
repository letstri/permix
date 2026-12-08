import type { PropType } from 'vue'

import { defineComponent } from '#imports'

import { usePermix } from './composables'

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
    const { check } = usePermix(props.instance as 'default')

    return () => {
      const allowed = (check as (...args: unknown[]) => boolean)(
        props.path,
        props.data
      )
      return (props.reverse ? !allowed : allowed)
        ? slots.default?.()
        : slots.otherwise?.()
    }
  },
})
