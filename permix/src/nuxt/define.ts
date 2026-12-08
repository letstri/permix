import type { Definition, Rules, RulesPaths } from '../core'

/**
 * A Permix instance declared in `shared/permix.ts` or `shared/permix/<name>.ts`.
 *
 * `rules` is a pure function of the request context, so the same file runs on
 * the server and in the browser. Function rules (`(post) => ...`) keep working
 * on the client because the client re-runs `rules(context)` instead of
 * receiving dehydrated booleans.
 */
export interface PermixDefinition<D extends Definition, C> {
  readonly rules: (context: C) => Rules<D>
  /** Type carrier, never set at runtime. */
  readonly '~types'?: { definition: D; context: C }
}

/**
 * Declare a Permix instance for the Nuxt module.
 *
 * @example
 * ```ts
 * // shared/permix.ts
 * import { definePermix } from 'permix/nuxt/define'
 *
 * export default definePermix<
 *   { post: [{ name: 'update'; type: { authorId: string } }] },
 *   { userId: string | null }
 * >(({ userId }) => ({
 *   post: { update: (post) => post?.authorId === userId },
 * }))
 * ```
 */
export function definePermix<D extends Definition, C = undefined>(
  rules: Rules<D> | ((context: C) => Rules<D>)
): PermixDefinition<D, C> {
  return {
    rules: typeof rules === 'function' ? rules : () => rules,
  }
}

/**
 * Augmented by the module's generated `.nuxt/types/permix.d.ts` with the
 * instances found in `shared/`.
 */
// eslint-disable-next-line typescript/no-empty-object-type
export interface PermixRegister {}

/**
 * The fallback before the module generates types uses the base `Definition`,
 * not `any`: `CheckArgs<any>` and `RulesPaths<any>` expand into huge
 * template-literal unions that cost gigabytes to type-check.
 */
export type PermixInstances = PermixRegister extends {
  instances: infer I extends Record<string, PermixDefinition<any, any>>
}
  ? I
  : { default: PermixDefinition<Definition, unknown> }

export type PermixInstanceName = keyof PermixInstances & string

/**
 * The server event type: `H3Event` in a Nuxt project (registered by the
 * module's Nitro types), a structural fallback otherwise. Kept structural so
 * the package works with h3 v1 and v2 without depending on either.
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
 * The request context shared by every instance: the intersection of the
 * context types their `rules` functions accept. Returned by
 * `server/permix.ts` and passed to every instance.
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
