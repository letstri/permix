<script lang="ts">
import type { Permix } from '../../core'
import { usePermix } from '../context.svelte'

const { permix, log }: {
  permix: Permix<{ post: ['create', 'read'] }>
  /** Records every rendered value of `post.create`. */
  log?: (create: string) => void
} = $props()

// svelte-ignore state_referenced_locally
const permissions = usePermix(permix)

function record(create: string) {
  log?.(create)
  return create
}
</script>

<div data-testid="create">{record(permissions.check('post.create').toString())}</div>
<div data-testid="ready">{permissions.isReady.toString()}</div>
