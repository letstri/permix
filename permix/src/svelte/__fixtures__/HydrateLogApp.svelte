<script lang="ts">
import type { DehydratedState, Permix, ValidateDefinition } from '../../core'
import HydrateConsumer from './HydrateConsumer.svelte'
import PermixHydrate from '../PermixHydrate.svelte'
import PermixProvider from '../PermixProvider.svelte'

type D = ValidateDefinition<{ post: ['create', 'read'] }>

const { permix, state, log }: {
  permix: Permix<D>
  state: DehydratedState<D>
  log: (create: string) => void
} = $props()
</script>

<PermixProvider {permix}>
  <PermixHydrate {state}>
    <HydrateConsumer {permix} {log} />
  </PermixHydrate>
</PermixProvider>
