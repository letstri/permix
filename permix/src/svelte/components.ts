import type {
  ComponentConstructorOptions,
  ComponentInternals,
  Snippet,
  SvelteComponent,
} from 'svelte'

import type {
  CheckDataProps,
  DataAtPath,
  Definition,
  Permix,
  RulesPaths,
} from '../core'
import Check from './Check.svelte'

export type CheckProps<D extends Definition, P extends RulesPaths<D>> = {
  path: P
  reverse?: boolean
  children: Snippet
  otherwise?: Snippet
} & CheckDataProps<DataAtPath<D, P>>

/**
 * `<Check>` generic over `path` so `data` is typed per action. Call signature:
 * Svelte 5 component; construct signature: lets svelte-check infer `path` in
 * markup (as with `generics`).
 */
export interface CheckComponent<D extends Definition> {
  <P extends RulesPaths<D>>(
    this: void,
    internals: ComponentInternals,
    props: CheckProps<D, P>
  ): Record<string, never>
  new <P extends RulesPaths<D>>(
    options: ComponentConstructorOptions<CheckProps<D, P>>
  ): SvelteComponent<CheckProps<D, P>>
}

export interface PermixComponents<D extends Definition> {
  Check: CheckComponent<D>
}

/**
 * Type-safe Svelte components; `permix` only types them, `<Check>` reads the
 * nearest `<PermixProvider>`.
 * @link https://permix.letstri.dev/docs/integrations/svelte
 */
export function createComponents<D extends Definition>(
  // eslint-disable-next-line no-unused-vars
  permix: Pick<Permix<D>, 'getRules' | 'check'>
): PermixComponents<D> {
  return {
    Check: Check as unknown as CheckComponent<D>,
  }
}
