<script lang="ts">
import type { DehydratedState, Permix, ValidateDefinition } from '../../core'
import { createComponents } from '../components'
import PermixHydrate from '../PermixHydrate.svelte'
import PermixProvider from '../PermixProvider.svelte'

type Definition = ValidateDefinition<{
  post: [{ name: 'edit', type: { authorId: string }, required: true }]
}>

const { permix, state }: {
  permix: Permix<Definition>
  state: DehydratedState<Definition>
} = $props()

// svelte-ignore state_referenced_locally
const { Check } = createComponents(permix)
</script>

<PermixProvider {permix}>
  <PermixHydrate {state}>
    <span data-testid="own">
      <Check path="post.edit" data={{ authorId: '1' }}>
        true
        {#snippet otherwise()}false{/snippet}
      </Check>
    </span>
    <span data-testid="other">
      <Check path="post.edit" data={{ authorId: '2' }}>
        true
        {#snippet otherwise()}false{/snippet}
      </Check>
    </span>
  </PermixHydrate>
</PermixProvider>
