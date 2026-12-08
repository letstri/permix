<script lang="ts">
import type { Snippet } from 'svelte'
import type { DehydratedState } from '../core'
import { onMount, untrack } from 'svelte'
import { createPermix } from '../core'
import { providePermix, usePermixContext } from './context.svelte.js'

// Not bound as `state`: that name would turn `$state` into a store read.
const { state: dehydrated, children }: { state: DehydratedState<any>, children: Snippet } = $props()

// During SSR, hydrate a render-local instance so concurrent requests never
// share state through a module-level instance.
// Require a provider on the server too, so a missing one fails during SSR
// instead of only in the browser.
const context = usePermixContext()

let mounted = $state(false)

if (typeof window === 'undefined') {
  const local = createPermix<any>()
  // svelte-ignore state_referenced_locally
  local.hydrate(dehydrated)
  providePermix(local)
}
else {
  // Hydrate before children render, and again whenever `state` changes until
  // `setup()` runs: then `setup()` owns the rules, and a new `state` would only
  // replace its function rules with dehydrated booleans.
  // Track both `state` and the provider's instance, so a swapped instance is
  // hydrated even when `state` is unchanged.
  $effect.pre(() => {
    const next = dehydrated
    const permix = context.permix
    untrack(() => {
      if (!permix.isReady()) {
        permix.hydrate(next)
      }
    })
  })

  // The server always renders `state` (it can't know what the browser set
  // up), so when the instance is already set up, the first render still uses
  // `state` from a render-local instance to match the server markup, and the
  // provider's instance stays untouched. Once mounted, the subtree switches
  // to the provider's instance and its `setup()` rules.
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
