<script lang="ts">
import type { Snippet } from 'svelte'
import type { DehydratedState } from '../core'
import { onMount, untrack } from 'svelte'
import { createPermix } from '../core'
import { providePermix, usePermixContext } from './context.svelte.js'

// Not `state`: that name turns `$state` into a store read.
const { state: dehydrated, children }: { state: DehydratedState<any>, children: Snippet } = $props()

// SSR: render-local instance so concurrent requests never share state.
// Provider required on the server too, so a missing one fails in SSR.
const context = usePermixContext()

let mounted = $state(false)

if (typeof window === 'undefined') {
  const local = createPermix<any>()
  // svelte-ignore state_referenced_locally
  local.hydrate(dehydrated)
  providePermix(local)
}
else {
  // Hydrate before children render and on `state` or provider-instance change,
  // until `setup()` runs (then its function rules win over booleans).
  $effect.pre(() => {
    const next = dehydrated
    const permix = context.permix
    untrack(() => {
      if (!permix.isReady()) {
        permix.hydrate(next)
      }
    })
  })

  // SSR always renders `state`. If already set up, the first render uses a
  // local `state` instance to match SSR markup (provider untouched), then
  // switches to the provider on mount.
  if (context.permix.isReady()) {
    const local = createPermix<any>()
    // svelte-ignore state_referenced_locally
    local.hydrate(dehydrated)
    onMount(() => {
      mounted = true
    })
    providePermix(() => (mounted ? context.permix : local))
  }
}
</script>

{@render children()}
