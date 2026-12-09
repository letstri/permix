import type { ComputedRef, InjectionKey } from 'vue'
import {
  computed,
  getCurrentScope,
  inject,
  onScopeDispose,
  provide,
  shallowRef,
  watch,
} from 'vue'

import type { Definition, Permix, Rules } from '../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
  isReady: boolean
  rules: Rules<T> | null
}

const PERMIX_CONTEXT_KEY = Symbol('vue-permix') as InjectionKey<
  ComputedRef<PermixContext<any>>
>

/**
 * Provide the Permix context for `source` (an instance, or a getter that may
 * return a different instance over time) and keep it in sync with it.
 *
 * The subscription lives only in the browser and is removed when the current
 * effect scope (the providing component) is disposed. Server renders are a
 * single pass and never run unmount hooks, so subscribing there would leak a
 * listener per request on a shared instance.
 */
export function providePermixContext(
  source: Permix<any> | (() => Permix<any>)
) {
  const getPermix = typeof source === 'function' ? source : () => source
  const initial = getPermix()

  if (!initial) {
    throw new Error(
      '[Permix]: Looks like you forgot to provide the permix instance to PermixProvider'
    )
  }

  const permix = shallowRef(initial)
  const snapshot = shallowRef(initial.getSnapshot())

  provide(
    PERMIX_CONTEXT_KEY,
    computed(() => ({ permix: permix.value, ...snapshot.value }))
  )

  if (typeof window === 'undefined') {
    return
  }

  let unsubscribe = initial.subscribe(() => {
    snapshot.value = initial.getSnapshot()
  })

  watch(getPermix, (next) => {
    if (!next || next === permix.value) {
      return
    }
    unsubscribe()
    permix.value = next
    snapshot.value = next.getSnapshot()
    unsubscribe = next.subscribe(() => {
      snapshot.value = next.getSnapshot()
    })
  })

  if (getCurrentScope()) {
    onScopeDispose(() => {
      unsubscribe()
    })
  }
}

export function usePermixContext<T extends Definition = any>() {
  const context = inject(PERMIX_CONTEXT_KEY)

  if (!context) {
    throw new Error(
      '[Permix]: Looks like you forgot to wrap your app with <PermixProvider>'
    )
  }

  return context as ComputedRef<PermixContext<T>>
}
