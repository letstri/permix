import type { PropType } from 'vue'

import { defineComponent } from '#imports'

import type { PermixInstanceName, PermixPath } from '../../define'
import { checkReactive } from './composables'
import { getInstance, usePermixAppState } from './state'

/** Path of any instance (not type-matched to `instance`). */
type AnyPermixPath = {
  [N in PermixInstanceName]: PermixPath<N>
}[PermixInstanceName]

/**
 * Default slot if allowed, else `otherwise` (also while loading). `path` and
 * `instance` typed from `shared/permix`; unknown path denies and warns.
 */
export const PermixCheck = defineComponent({
  name: 'PermixCheck',
  props: {
    path: { type: String as PropType<AnyPermixPath>, required: true },
    // oxlint-disable-next-line vue/require-default-prop -- `undefined` means "no data"
    data: { type: null as unknown as PropType<unknown>, required: false },
    // No `default`: it would pin the emitted type to build-time names
    // (`'default'`), not the app's. `undefined` = default instance.
    // oxlint-disable-next-line vue/require-default-prop
    instance: { type: String as PropType<PermixInstanceName>, required: false },
    reverse: { type: Boolean, default: false },
  },
  setup(props, { slots }) {
    const state = usePermixAppState()

    return () => {
      // Per render so `instance` prop changes apply.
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
