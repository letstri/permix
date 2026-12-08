<script lang="ts">
import type { Snippet } from 'svelte'
import type { DehydratedState } from '../core'
import { untrack } from 'svelte'
import { createPermix } from '../core'
import { providePermix, usePermixContext } from './context.svelte.js'

const { state, children }: { state: DehydratedState<any>, children: Snippet } = $props()

// During SSR, hydrate a render-local instance so concurrent requests never
// share state through a module-level instance.
// Require a provider on the server too, so a missing one fails during SSR
// instead of only in the browser.
const context = usePermixContext()

if (typeof window === 'undefined') {
  const local = createPermix<any>()
  // svelte-ignore state_referenced_locally
  local.hydrate(state)
  providePermix(local)
}
else {
  // Hydrate before children render, and again whenever `state` changes until
  // `setup()` runs: then `setup()` owns the rules, and a new `state` would only
  // replace its function rules with dehydrated booleans.
  $effect.pre(() => {
    const next = state
    untrack(() => {
      if (!context.permix.isReady()) {
        context.permix.hydrate(next)
      }
    })
  })
}
</script>

{@render children()}
