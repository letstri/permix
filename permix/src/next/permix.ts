import { cache } from 'react'

import type { Permix as PermixCore } from '../core'
import { createTemplate } from '../core'
import { createInstanceFactory } from '../core/adapter'
import type { CheckArgs } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules, RulesPaths } from '../core/permix'
import type { DehydratedState } from '../core/rules'
import type { MaybePromise } from '../utils'

type InstanceFactory<D extends Definition> = ReturnType<
  typeof createInstanceFactory<D>
>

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
 * check synchronously.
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
 * The helper returned by `createPermix<D>(rules)`: it resolves the rules once
 * per request on first use, so every method is async.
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
 *
 * Pass a `rules` callback to have the helper resolve the rules itself, once
 * per request, the first time any layout, page, route handler or server
 * action uses it. Its methods are then async:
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
 * Without `rules`, call `setup()` yourself and check synchronously. Next.js
 * renders layouts and pages in parallel, so only check in the component (or
 * below the component) that called `setup()`.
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
  const getState = cache(
    (): { permix: PermixCore<D>; ready?: Promise<PermixCore<D>> } => ({
      permix: create(),
    })
  )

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

  function get(): Promise<PermixCore<D>> {
    const state = getState()

    // Store the promise before any user code (the rules callback, `setup`
    // hooks) runs, so a re-entrant call waits for it instead of starting the
    // setup again.
    state.ready ??= Promise.resolve().then(async () => {
      state.permix.setup(await resolveRules())
      return state.permix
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
