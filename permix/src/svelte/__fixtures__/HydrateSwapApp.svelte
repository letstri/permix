<script lang="ts">
import type { DehydratedState, Permix, ValidateDefinition } from '../../core'
import HydrateConsumer from './HydrateConsumer.svelte'
import PermixHydrate from '../PermixHydrate.svelte'
import PermixProvider from '../PermixProvider.svelte'

type D = ValidateDefinition<{ post: ['create', 'read'] }>

// Not `state`: it would shadow the `$state` rune as a store.
const { first, second, dehydrated }: {
  first: Permix<D>
  second: Permix<D>
  dehydrated: DehydratedState<D>
} = $props()

// Swap the provider's instance without touching `dehydrated`.
// svelte-ignore state_referenced_locally
let permix = $state.raw(first)
</script>

<button data-testid="swap" onclick={() => (permix = second)}>swap</button>
<PermixProvider {permix}>
  <PermixHydrate state={dehydrated}>
    <HydrateConsumer {permix} />
  </PermixHydrate>
</PermixProvider>
