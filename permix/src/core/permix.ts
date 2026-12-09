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

// Caps recursion depth ("Type instantiation is excessively deep").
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

/** Immutable state; a new object per `setup()`/`hydrate()`, so identity detects changes. */
export interface PermixSnapshot<D extends Definition> {
  readonly rules: Rules<D> | null
  readonly isReady: boolean
}

export interface Permix<D extends Definition> {
  /** Set rules (shape of `D`; each leaf is `boolean` or `(data) => boolean`). Call before `check()`. */
  setup: (rules: Rules<D>) => void

  /**
   * Evaluate rules. Forms:
   * - Dot-path (`'post.edit'`), plus data if the action declares `type` (required iff `required: true`).
   * - `'~any'` / `'~all'`: any / every rule truthy (dynamic rules called with no data); scope with a prefix, e.g. `'post.~all'`.
   * - Callback `c => c('a') && !c('b')`: `c` returns a plain boolean.
   */
  check: (...args: CheckArgs<D>) => boolean

  /** Serialize rules to JSON. Function rules are called once with no data; re-run `setup()` on the client for data-dependent rules. */
  dehydrate: () => DehydratedState<D>

  /**
   * Restore booleans from `dehydrate()`. Does not mark ready: `isReady()` stays `false` until `setup()`,
   * since function rules are lost; this surfaces a forgotten `setup()`.
   */
  hydrate: (state: DehydratedState<D>) => void

  /** Reusable rules for `setup()`: static → zero-arg function; dynamic → takes a param. */
  template: <T = void>(
    rules: Rules<D> | ((param: T) => Rules<D>)
  ) => (() => Rules<D>) | ((param: T) => Rules<D>)

  /** Listen to an event; returns an unsubscribe function. */
  hook: <K extends keyof PermixHooks<D>>(
    name: K,
    fn: PermixHooks<D>[K]
  ) => () => void

  /** Listen to an event once. */
  hookOnce: <K extends keyof PermixHooks<D>>(
    name: K,
    fn: PermixHooks<D>[K]
  ) => void

  /** `true` after `setup()` or initial rules; `hydrate()` alone does not count. */
  isReady: () => boolean

  /** Resolves once ready (see `isReady`); `hydrate()` does not resolve it. */
  isReadyAsync: () => Promise<void>

  getRules: () => Rules<D> | null

  /** Stable until next `setup()`/`hydrate()`; usable with `useSyncExternalStore`. */
  getSnapshot: () => PermixSnapshot<D>

  /** Call `listener` after each `setup()`/`hydrate()`, once the snapshot is updated. Returns unsubscribe. */
  subscribe: (listener: () => void) => () => void

  /** Type-only definition (`typeof permix.$inferDefinition`); `undefined` at runtime. */
  readonly $inferDefinition: D

  /** Type-only union of valid paths (`typeof permix.$inferPath`); `undefined` at runtime. */
  readonly $inferPath: RulesPaths<D>
}

/** Create a type-safe Permix instance. */
export function createPermix<D extends Definition>(
  initialRules?: Rules<D>
): Permix<D> {
  let rules: Rules<D> | null = initialRules ?? null
  let ready = !!initialRules
  const hooks = createHooks<PermixHooks<D>>()

  // Not `Promise.withResolvers`: unsupported in Safari < 17.4.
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

  /** Run all steps even if one throws (so `ready`/subscribers still fire), then rethrow the first error. */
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
      // Publish before hooks run so they see a consistent snapshot.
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
