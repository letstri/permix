<script lang="ts">
import type { Snippet } from 'svelte'
import type { DehydratedState } from '../core'
import { untrack } from 'svelte'
import { createPermix } from '../core'
import { providePermix, usePermixContext } from './context.svelte'

const { state, children }: { state: DehydratedState<any>, children: Snippet } = $props()

// During SSR, hydrate a render-local instance so concurrent requests never
// share state through a module-level instance.
if (typeof window === 'undefined') {
  const local = createPermix<any>()
  // svelte-ignore state_referenced_locally
  local.hydrate(state)
  providePermix(local)
}
else {
  const context = usePermixContext()

  // Hydrate before children render, and again whenever `state` changes.
  $effect.pre(() => {
    const next = state
    untrack(() => context.permix.hydrate(next))
  })
}
</script>

{@render children()}
