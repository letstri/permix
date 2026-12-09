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
 * Provide and sync context for `source` (instance or getter that may swap).
 * Subscribes only in the browser, removed on scope dispose: SSR never runs
 * unmount hooks, so it would leak a listener per request.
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
