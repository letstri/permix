import type { CheckArgs, CheckContext } from './check'
import { createCheck, createCheckContext } from './check'
import type { Action, ActionName, Definition } from './definitions'
import { PermixNotReadyError } from './errors'
import { createHooks } from './hooks'
import type { DehydratedState, Rules } from './rules'
import { createRules, dehydrateRules, hydrateRules } from './rules'
import { createTemplate } from './template'

export type { DehydratedState, Rules } from './rules'

type ActionArgs<A extends Action> = A extends { type: infer T; required: true }
  ? [T]
  : A extends { type: infer T }
    ? [T?]
    : []

type ActionByName<A extends Action, N extends string> = A extends unknown
  ? ActionName<A> extends N
    ? A
    : never
  : never

// Caps recursion depth to avoid "Type instantiation is excessively deep" errors.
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

export type RulesPaths<
  D,
  Prefix extends string = '',
  N extends unknown[] = Depth,
> = N extends [unknown, ...infer Rest]
  ? D extends readonly Action[]
    ? `${Prefix}${ActionName<D[number]>}`
    : {
        [K in keyof D & string]: D[K] extends Definition
          ? RulesPaths<D[K], `${Prefix}${K}.`, Rest>
          : never
      }[keyof D & string]
  : never

export type SpecialSymbol = '~any' | '~all'

export type SpecialPath<
  D,
  Prefix extends string = '',
  N extends unknown[] = Depth,
> = N extends [unknown, ...infer Rest]
  ? | `${Prefix}${SpecialSymbol}`
    | (D extends readonly Action[]
        ? never
        : {
            [K in keyof D & string]: D[K] extends Definition
              ? SpecialPath<D[K], `${Prefix}${K}.`, Rest>
              : never
          }[keyof D & string])
  : never

export type DataAtPath<
  D,
  P extends string,
  N extends unknown[] = Depth,
> = N extends [unknown, ...infer Rest]
  ? D extends readonly Action[]
    ? ActionArgs<ActionByName<D[number], P>>
    : P extends `${infer K}.${infer Tail}`
      ? K extends keyof D
        ? DataAtPath<D[K], Tail, Rest>
        : never
      : never
  : never

export type CheckerFn<D extends Definition> = <P extends RulesPaths<D>>(
  path: P,
  ...data: DataAtPath<D, P>
) => boolean

export interface PermixHooks<D extends Definition = Definition> {
  setup: () => void
  ready: () => void
  check: (context: CheckContext<D>) => void
}

/**
 * Immutable view of a Permix instance's state. A new object is created on
 * every `setup()` and `hydrate()`, so identity comparison detects changes.
 */
export interface PermixSnapshot<D extends Definition> {
  readonly rules: Rules<D> | null
  readonly isReady: boolean
}

export interface Permix<D extends Definition> {
  /**
   * Provide the rules for this Permix instance. Must be called before `check()`.
   *
   * The rules object mirrors the shape of `D`: every leaf action becomes either
   * a `boolean` or a `(data) => boolean` validator.
   *
   * @example
   * ```ts
   * permix.setup({
   *   post: {
   *     create: true,
   *     edit: (post) => post.authorId === currentUserId,
   *   },
   * })
   * ```
   */
  setup: (rules: Rules<D>) => void

  /**
   * Evaluate the current rules. Accepts one of three calling forms:
   *
   * - **Dot-path** — check a single action at a leaf path. Pass extra
   *   arguments after the path when the matched action declares `type`
   *   (required when `required: true`, optional otherwise).
   * - **Special token** — `'~any'` returns `true` if **any** rule in the tree
   *   (including dynamic ones called with no data) is truthy; `'~all'` returns
   *   `true` only if **every** rule is truthy. Prefix with a dot-path to scope
   *   the aggregation to a subtree, e.g. `'post.~all'` or
   *   `'workspace.customer.~any'`.
   * - **Callback** — compose multiple checks. `c` eagerly evaluates a rule and
   *   returns a plain boolean, so combine with `&&`, `||`, `!`, ternaries, or
   *   any custom logic.
   *
   * @example
   * ```ts
   * permix.check('post.create')
   * permix.check('post.edit', { authorId })
   * permix.check('~any')
   * permix.check('~all')
   * permix.check('post.~all')
   * permix.check('workspace.customer.~any')
   * permix.check(c => c('post.read') && c('post.edit'))
   * permix.check(c => !c('post.read'))
   * ```
   */
  check: (...args: CheckArgs<D>) => boolean

  /**
   * Serialize the current rules into a JSON-safe object.
   *
   * Function-based rules are invoked once (with no check data) and their
   * boolean result is stored. Re-run `setup()` on the client if you need
   * dynamic rules that depend on check-time data.
   *
   * @example
   * ```ts
   * const state = permix.dehydrate()
   * // { post: { create: true, edit: false } }
   * ```
   */
  dehydrate: () => DehydratedState<D>

  /**
   * Restore rules from a value produced by `dehydrate()`.
   *
   * Hydration restores only the serialized booleans and **does not** mark the
   * instance as ready: `isReady()` stays `false` and `isReadyAsync()` stays
   * pending until `setup()` is called. This is deliberate — dehydrated state
   * loses function-based rules, so you must re-run `setup()` on the client to
   * fully restore them. Gating on readiness surfaces a forgotten `setup()`
   * instead of silently serving collapsed permissions.
   *
   * @example
   * ```ts
   * permix.hydrate(serverState) // isReady() === false
   * permix.setup(clientRules)   // isReady() === true
   * ```
   */
  hydrate: (state: DehydratedState<D>) => void

  /**
   * Define reusable permission rules separate from `setup()`.
   *
   * Static templates return a zero-arg function; dynamic templates accept
   * runtime parameters and return rules for `setup()`.
   *
   * @example
   * ```ts
   * const adminPermissions = permix.template({
   *   post: { create: true, read: true },
   * })
   * permix.setup(adminPermissions())
   * ```
   */
  template: <T = void>(
    rules: Rules<D> | ((param: T) => Rules<D>)
  ) => (() => Rules<D>) | ((param: T) => Rules<D>)

  /**
   * Register a hook that fires every time the named event occurs.
   * Returns a function that removes the listener.
   *
   * @example
   * ```ts
   * const remove = permix.hook('setup', () => {
   *   console.log('Permissions were updated')
   * })
   * ```
   */
  hook: <K extends keyof PermixHooks<D>>(
    name: K,
    fn: PermixHooks<D>[K]
  ) => () => void

  /**
   * Register a hook that fires only once for the named event.
   *
   * @example
   * ```ts
   * permix.hookOnce('setup', () => {
   *   console.log('Permissions were updated once')
   * })
   * ```
   */
  hookOnce: <K extends keyof PermixHooks<D>>(
    name: K,
    fn: PermixHooks<D>[K]
  ) => void

  /**
   * Returns `true` if `setup()` has been called at least once (or initial
   * rules were passed to `createPermix`). `hydrate()` alone does **not** make
   * the instance ready.
   */
  isReady: () => boolean

  /**
   * Returns a promise that resolves once the instance is ready — i.e. once
   * `setup()` has been called, or initial rules were provided. `hydrate()`
   * does **not** resolve it. Resolves immediately if already ready.
   *
   * @example
   * ```ts
   * await permix.isReadyAsync()
   * permix.check('post.create')
   * ```
   */
  isReadyAsync: () => Promise<void>

  /**
   * Returns the current rules object.
   */
  getRules: () => Rules<D> | null

  /**
   * Returns the current {@link PermixSnapshot}. The same object is returned
   * until the next `setup()` or `hydrate()`, which makes it usable as an
   * external-store snapshot (e.g. React's `useSyncExternalStore`).
   */
  getSnapshot: () => PermixSnapshot<D>

  /**
   * Call `listener` after every `setup()` and `hydrate()`, once the new
   * snapshot (rules and readiness) is in place. Returns an unsubscribe
   * function.
   *
   * @example
   * ```ts
   * const unsubscribe = permix.subscribe(() => {
   *   render(permix.getSnapshot())
   * })
   * ```
   */
  subscribe: (listener: () => void) => () => void

  /**
   * Type-only carrier for the Permix definition schema. Use with `typeof` to
   * derive the definition without restating it. Always `undefined` at runtime.
   *
   * @example
   * ```ts
   * type Def = typeof permix.$inferDefinition
   * const other = createPermix<typeof permix.$inferDefinition>()
   * ```
   */
  readonly $inferDefinition: D

  /**
   * Type-only carrier for the union of all valid permission paths
   * (e.g. `'user.create' | 'post.read'`). Use with `typeof` to derive
   * path types without repeating the definition. Always `undefined` at runtime.
   *
   * @example
   * ```ts
   * const path: typeof permix.$inferPath = 'user.create'
   *
   * const ALL = ['user.create', 'job.remove'] satisfies (typeof permix.$inferPath)[]
   * ```
   */
  readonly $inferPath: RulesPaths<D>
}

/**
 * Create a type-safe Permix instance.
 *
 * @example Flat definition
 * ```ts
 * const permix = createPermix<['read', 'write']>()
 * permix.setup({ read: true, write: false })
 * permix.check('read') // true
 * ```
 *
 * @example Nested definition
 * ```ts
 * const permix = createPermix<{
 *   post: ['create', 'read']
 *   user: ['invite']
 * }>()
 * permix.setup({
 *   post: { create: true, read: true },
 *   user: { invite: false },
 * })
 * permix.check('post.create') // true
 * permix.check('user.invite') // false
 * ```
 *
 * @example Per-action data types
 * ```ts
 * const permix = createPermix<{
 *   post: [
 *     'create',
 *     'read',
 *     { name: 'edit', type: { authorId: string }, required: true },
 *   ]
 * }>()
 * permix.setup({
 *   post: {
 *     create: true,
 *     read: true,
 *     edit: post => post.authorId === me.id,
 *   },
 * })
 * permix.check('post.create')                // true
 * permix.check('post.edit', { authorId: '1' }) // true/false
 * ```
 */
export function createPermix<D extends Definition>(
  initialRules?: Rules<D>
): Permix<D> {
  let rules: Rules<D> | null = initialRules ?? null
  let ready = !!initialRules
  const hooks = createHooks<PermixHooks<D>>()

  // Not `Promise.withResolvers`: it is missing in browsers this client-side
  // library still supports (e.g. Safari < 17.4).
  let resolveReady: () => void = () => undefined
  const readyPromise = ready
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        resolveReady = resolve
      })

  const checkFn = createCheck<D>(() => rules)

  let snapshot: PermixSnapshot<D> = { rules, isReady: ready }
  const listeners = new Set<() => void>()

  function notify() {
    for (const listener of listeners) {
      listener()
    }
  }

  /**
   * Run every step of a committed state change even if one throws, so a
   * throwing hook can't swallow the `ready` event or leave subscribers on a
   * stale snapshot. Rethrows the first error afterwards.
   */
  function runAll(steps: (() => void)[]) {
    let failed = false
    let firstError: unknown
    for (const step of steps) {
      try {
        step()
      } catch (error) {
        if (!failed) {
          failed = true
          firstError = error
        }
      }
    }
    if (failed) {
      throw firstError
    }
  }

  return {
    setup(r) {
      const becameReady = !ready
      rules = createRules<D>(r)
      ready = true
      // Publish the new state before any hook runs, so hooks and listeners
      // always observe a consistent snapshot.
      snapshot = { rules, isReady: ready }
      if (becameReady) {
        resolveReady()
      }
      runAll([
        () => {
          hooks.callHook('setup')
        },
        () => {
          if (becameReady) {
            hooks.callHook('ready')
          }
        },
        notify,
      ])
    },
    check(...args: CheckArgs<D>): boolean {
      const context = createCheckContext<D>(...args)
      hooks.callHook('check', context)
      return checkFn(...args)
    },
    dehydrate() {
      if (!rules) {
        throw new PermixNotReadyError()
      }
      return dehydrateRules(rules) as DehydratedState<D>
    },
    hydrate(state) {
      rules = hydrateRules(state)
      snapshot = { rules, isReady: ready }
      runAll([
        () => {
          hooks.callHook('setup')
        },
        notify,
      ])
    },
    template(rules) {
      return createTemplate(rules)
    },
    hook: hooks.hook,
    hookOnce: hooks.hookOnce,
    isReady: () => ready,
    isReadyAsync: () => readyPromise,
    getRules: () => rules,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    $inferDefinition: undefined as unknown as D,
    $inferPath: undefined as unknown as RulesPaths<D>,
  }
}
