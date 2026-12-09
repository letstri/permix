export interface ActionSpec {
  name: string
  type?: unknown
  required?: boolean
}

export type Action = string | ActionSpec

/** Permissions tree for `createPermix<D>()`: an action array or nested objects of them. */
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

/** Name containing `.` or starting with `~` (breaks dot-paths). */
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
 * Validate a definition where it is declared. Resolves to `D`, or to an error naming the
 * entity/action that contains `.` or starts with `~` (both break dot-paths like `post.~all`).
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
