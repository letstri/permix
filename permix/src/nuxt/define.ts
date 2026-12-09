import type { Definition, Rules, RulesPaths } from '../core'

/**
 * Instance from `shared/permix.ts` or `shared/permix/<name>.ts`. `rules` is a
 * pure function of the request context, run on server and browser, so function
 * rules work on the client (no dehydrated booleans).
 */
export interface PermixDefinition<D extends Definition, C> {
  readonly rules: (context: C) => Rules<D>
  /** Type carrier, never set at runtime. */
  readonly '~types'?: { definition: D; context: C }
}

/** Declare a Permix instance for the Nuxt module. */
export function definePermix<D extends Definition, C = undefined>(
  rules: Rules<D> | ((context: C) => Rules<D>)
): PermixDefinition<D, C> {
  return {
    rules: typeof rules === 'function' ? rules : () => rules,
  }
}

/** Augmented by generated `.nuxt/types/permix.d.ts` with `shared/` instances. */
// eslint-disable-next-line typescript/no-empty-object-type
export interface PermixRegister {}

/**
 * Pre-codegen fallback uses `Definition`, not `any`: `CheckArgs<any>` and
 * `RulesPaths<any>` expand into huge unions costing gigabytes to type-check.
 */
export type PermixInstances = PermixRegister extends {
  instances: infer I extends Record<string, PermixDefinition<any, any>>
}
  ? I
  : { default: PermixDefinition<Definition, unknown> }

export type PermixInstanceName = keyof PermixInstances & string

/**
 * `H3Event` in Nuxt (via Nitro types), else structural so h3 v1 and v2 work
 * without depending on either.
 */
export type PermixEvent = PermixRegister extends { event: infer E }
  ? E
  : { context: Record<string, any> }

export type PermixDefinitionOf<N extends PermixInstanceName> =
  PermixInstances[N] extends PermixDefinition<infer D, any> ? D : never

type ContextOf<T> =
  T extends PermixDefinition<any, infer C>
    ? undefined extends C
      ? unknown
      : C
    : unknown

/**
 * Request context: intersection of all instances' `rules` context types.
 * Returned by `server/permix.ts`.
 */
export type PermixContext = {
  [N in PermixInstanceName]: (context: ContextOf<PermixInstances[N]>) => void
}[PermixInstanceName] extends (context: infer C) => void
  ? C
  : unknown

export type PermixPath<N extends PermixInstanceName = 'default'> = RulesPaths<
  PermixDefinitionOf<N>
>

/** Value of `definePageMeta({ permix })`. */
export type PermixPageRule =
  | PermixPath
  | {
      [N in PermixInstanceName]: {
        path: PermixPath<N>
        /** Navigate here instead of throwing a 403 error. */
        redirect?: string
      } & (N extends 'default' ? { instance?: N } : { instance: N })
    }[PermixInstanceName]
