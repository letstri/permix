import type { ComputedRef, InjectionKey } from 'vue'
import { computed, inject, provide, shallowRef } from 'vue'

import type { Definition, Permix, Rules } from '../core'

export interface PermixContext<T extends Definition> {
  permix: Permix<T>
  isReady: boolean
  rules: Rules<T> | null
}

const PERMIX_CONTEXT_KEY = Symbol('vue-permix') as InjectionKey<
  ComputedRef<PermixContext<any>>
>

export function providePermixContext(permix: Permix<any>) {
  if (!permix) {
    throw new Error(
      '[Permix]: Looks like you forgot to provide the permix instance to PermixProvider'
    )
  }

  const snapshot = shallowRef(permix.getSnapshot())

  provide(
    PERMIX_CONTEXT_KEY,
    computed(() => ({ permix, ...snapshot.value }))
  )

  return permix.subscribe(() => {
    snapshot.value = permix.getSnapshot()
  })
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
