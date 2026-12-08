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
 * `<Check>` bound to a definition and generic over `path`, so `data` is typed
 * for the action at that path. The call signature is the Svelte 5 component
 * shape; the construct signature is what svelte-check uses to infer `path`
 * in markup (the same shape Svelte gives a component with `generics`).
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
 * Creates type-safe Permix components for Svelte bound to your instance. Only
 * its type is used; `<Check>` reads the instance from the nearest
 * `<PermixProvider>`.
 *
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
