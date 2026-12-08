<script lang="ts" generics="D extends Definition">
// Internal: use `createComponents()`, which types `data` per `path`.
import type { Snippet } from 'svelte'
import type { CheckArgs, Definition, RulesPaths } from '../core'
import { PermixNotReadyError } from '../core'
import { usePermixContext } from './context.svelte.js'

const {
  path,
  data,
  reverse = false,
  children,
  otherwise,
}: {
  path: RulesPaths<D>
  data?: unknown
  reverse?: boolean
  children: Snippet
  otherwise?: Snippet
} = $props()

const context = usePermixContext<D>()

const hasPermission = $derived.by(() => {
  // Reading `context.rules` re-runs the check after `setup()`/`hydrate()`.
  if (!context.rules) {
    throw new PermixNotReadyError()
  }
  return context.permix.check(...([path, data] as unknown as CheckArgs<D>))
})
</script>

{#if reverse ? !hasPermission : hasPermission}
  {@render children()}
{:else if otherwise}
  {@render otherwise()}
{/if}
