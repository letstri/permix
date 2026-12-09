export interface ActionSpec {
  name: string
  type?: unknown
  required?: boolean
}

export type Action = string | ActionSpec

/**
 * The full type of a permissions tree passed to `createPermix<D>()`.
 *
 * @example Flat
 * ```ts
 * type D = ['read', 'write']
 * ```
 *
 * @example One level
 * ```ts
 * type D = {
 *   post: ['create', 'read']
 *   user: ['invite']
 * }
 * ```
 *
 * @example Deeply nested
 * ```ts
 * type D = {
 *   workspace: {
 *     member: ['invite', 'remove']
 *     billing: ['view', 'update']
 *   }
 * }
 * ```
 */
export type Definition = readonly Action[] | { [key: string]: Definition }

// Caps recursion depth, like `RulesPaths`.
type Depth = [
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
]

/** A name that would break dot-paths: it contains `.` or starts with `~`. */
type InvalidName<N> = N extends `${string}.${string}` | `~${string}` ? N : never

type InvalidNames<D, N extends unknown[] = Depth> = N extends [
  unknown,
  ...infer Rest,
]
  ? D extends readonly Action[]
    ? InvalidName<ActionName<D[number]>>
    : {
        [K in keyof D & string]: InvalidName<K> | InvalidNames<D[K], Rest>
      }[keyof D & string]
  : never

/**
 * Check a definition where you declare it, instead of where it is first
 * passed to `createPermix`. Resolves to `D` when it is valid, or to an error
 * message naming the entity or action that contains `.` or starts with `~`
 * (both would break dot-paths such as `post.~all`).
 *
 * @example
 * ```ts
 * export type PermissionsDefinition = ValidateDefinition<{
 *   post: ['create', 'read']
 * }>
 * ```
 */
export type ValidateDefinition<D extends Definition> = [
  InvalidNames<D>,
] extends [never]
  ? D
  : `[Permix]: "${InvalidNames<D> & string}" must not contain "." or start with "~"`

/** Resolves an {@link Action} to its string name. */
export type ActionName<A extends Action> = A extends string
  ? A
  : A extends { name: infer N extends string }
    ? N
    : never
