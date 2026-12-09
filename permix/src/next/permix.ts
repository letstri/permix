import { cache } from 'react'

import type { Permix as PermixCore } from '../core'
import { createTemplate, PermixError } from '../core'
import { createInstanceFactory } from '../core/adapter'
import type { CheckArgs } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules, RulesPaths } from '../core/permix'
import type { DehydratedState } from '../core/rules'
import type { MaybePromise } from '../utils'

type InstanceFactory<D extends Definition> = ReturnType<
  typeof createInstanceFactory<D>
>

interface RequestState<D extends Definition> {
  permix: PermixCore<D>
  ready?: Promise<PermixCore<D>>
  /** `true` while the rules callback runs. */
  resolving?: boolean
}

// The subset of `AsyncLocalStorage` used here. Next.js exposes it as a global
// in both the Node.js and Edge runtimes.
interface AsyncContext<T> {
  getStore: () => T | undefined
  run: <R>(store: T, callback: () => R) => R
}

function createAsyncContext<T>(): AsyncContext<T> | undefined {
  const { AsyncLocalStorage } = globalThis as {
    AsyncLocalStorage?: new () => AsyncContext<T>
  }
  return AsyncLocalStorage ? new AsyncLocalStorage() : undefined
}

interface NextPermixBase<D extends Definition> {
  /** Create a reusable rule set; see Templates in the docs. */
  template: <T = void>(
    rules: Rules<D> | ((param: T) => Rules<D>)
  ) => (param: T) => Rules<D>
  /** Listen to `setup`, `ready` or `check` on every request's instance. */
  hook: InstanceFactory<D>['hook']
  /** Like `hook`, but only for the first request that emits the event. */
  hookOnce: InstanceFactory<D>['hookOnce']
  $inferDefinition: D
  $inferPath: RulesPaths<D>
}

/**
 * The helper returned by `createPermix<D>()`: you call `setup()` yourself and
 * check synchronously. Only works while rendering: in route handlers and
 * server actions every call gets a new instance, so `check()` throws
 * `PermixNotReadyError` even after `setup()`.
 */
export interface NextPermix<D extends Definition> extends NextPermixBase<D> {
  /** Set the rules for the current request. */
  setup: (rules: Rules<D>) => void
  /** Check against the current request's rules. */
  check: PermixCore<D>['check']
  /** Serialize the current request's rules for `PermixHydrate`. */
  dehydrate: () => DehydratedState<D>
  /** The current request's core instance. */
  get: () => PermixCore<D>
  /** The current request's rules, or `null` before `setup()`. */
  getRules: () => Rules<D> | null
}

/**
 * The helper returned by `createPermix<D>(rules)`: it resolves the rules on
 * first use, so every method is async. Once per request while rendering; once
 * per call in route handlers and server actions.
 */
export interface NextAsyncPermix<
  D extends Definition,
> extends NextPermixBase<D> {
  /** Check against the current request's rules, resolving them first. */
  check: (...args: CheckArgs<D>) => Promise<boolean>
  /** Serialize the current request's rules for `PermixHydrate`. */
  dehydrate: () => Promise<DehydratedState<D>>
  /**
   * The current request's core instance, set up and ready. Use it for several
   * synchronous checks after a single `await`.
   */
  get: () => Promise<PermixCore<D>>
  /** The current request's rules. */
  getRules: () => Promise<Rules<D>>
}

/**
 * Create a per-request Permix helper for the Next.js App Router.
 *
 * Backed by React's `cache()`, so all server components within the same
 * render share one instance while concurrent requests stay fully isolated.
 * Outside a render (route handlers, server actions) `cache()` does not
 * memoize, so every call gets a new instance.
 *
 * Pass a `rules` callback to have the helper resolve the rules itself, the
 * first time any layout, page, route handler or server action uses it: once
 * per request while rendering, once per call elsewhere (which also fires the
 * `setup` and `ready` hooks again). Its methods are then async;
 * calling them inside the `rules` callback itself rejects with a `PermixError`,
 * because they would wait for the rules being resolved.
 *
 * @example
 * ```ts
 * // lib/permix.server.ts
 * import { createPermix } from 'permix/next'
 * import { getSession } from '@/lib/auth'
 *
 * export const permix = createPermix<PermissionsDefinition>(async () => {
 *   const session = await getSession()
 *   return { post: { create: !!session, read: true } }
 * })
 *
 * // app/posts/[id]/page.tsx
 * if (!(await permix.check('post.read', post))) notFound()
 * ```
 *
 * Without `rules`, call `setup()` yourself and check synchronously. This only
 * works while rendering: Next.js renders layouts and pages in parallel, so only
 * check in the component (or below the component) that called `setup()`, and
 * use a rules callback in route handlers and server actions.
 *
 * @link https://permix.letstri.dev/docs/integrations/next
 */
// The no-argument overload stays last: `ReturnType<typeof createPermix<D>>`
// reads the last overload, and must keep returning the synchronous helper.
export function createPermix<D extends Definition>(
  rules: () => MaybePromise<Rules<D>>
): NextAsyncPermix<D>
export function createPermix<D extends Definition>(): NextPermix<D>
export function createPermix<D extends Definition>(
  rules?: () => MaybePromise<Rules<D>>
): NextPermix<D> | NextAsyncPermix<D> {
  const { create, hook, hookOnce } = createInstanceFactory<D>()

  // Per-request isolation: concurrent requests each get their own state;
  // multiple callers within one render share it. Outside a render (route
  // handlers, server actions) `cache()` does not memoize, so each call gets a
  // fresh state.
  const getState = cache((): RequestState<D> => ({ permix: create() }))

  const base: NextPermixBase<D> = {
    template: <T = void>(rules: Rules<D> | ((param: T) => Rules<D>)) =>
      createTemplate<D, T>(rules),
    hook,
    hookOnce,
    $inferDefinition: undefined as unknown as D,
    $inferPath: undefined as unknown as RulesPaths<D>,
  }

  if (!rules) {
    const getPermix = () => getState().permix

    return {
      ...base,
      setup: (value) => {
        getPermix().setup(value)
      },
      check: (...args) => getPermix().check(...args),
      dehydrate: () => getPermix().dehydrate(),
      get: getPermix,
      getRules: () => getPermix().getRules(),
    } satisfies NextPermix<D>
  }

  const resolveRules = rules

  // The state being set up, for calls made by user code during the setup (the
  // rules callback, `setup` and `ready` hooks). Outside a render `getState()`
  // returns a new state on every call, so without it such a call would start
  // another setup, which would call the rules and hooks again, forever.
  const settingUp = createAsyncContext<RequestState<D>>()

  function get(): Promise<PermixCore<D>> {
    const inSetup = settingUp?.getStore()
    const state = inSetup ?? getState()

    // A call from inside the rules callback would wait for the rules it is
    // part of, so the request would never settle: fail loudly instead.
    if (inSetup?.resolving) {
      return Promise.reject(
        new PermixError(
          'Do not use the permix/next helper inside its own rules function: it waits for those rules. Read what you need (e.g. the session) directly.'
        )
      )
    }

    // Store the promise before any user code runs, so a re-entrant call in the
    // same render waits for it instead of starting the setup again.
    state.ready ??= Promise.resolve().then(() => {
      const setup = async () => {
        state.resolving = true
        let resolved: Rules<D>
        try {
          resolved = await resolveRules()
        } finally {
          state.resolving = false
        }
        state.permix.setup(resolved)
        return state.permix
      }
      return settingUp ? settingUp.run(state, setup) : setup()
    })

    return state.ready
  }

  return {
    ...base,
    async check(...args) {
      const instance = await get()
      return instance.check(...args)
    },
    async dehydrate() {
      const instance = await get()
      return instance.dehydrate()
    },
    get,
    async getRules() {
      const instance = await get()
      return instance.getRules() as Rules<D>
    },
  } satisfies NextAsyncPermix<D>
}
