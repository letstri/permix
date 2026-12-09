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

// `AsyncLocalStorage` subset; a global in Next.js Node.js and Edge runtimes.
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
  /** Reusable rule set; see Templates in the docs. */
  template: <T = void>(
    rules: Rules<D> | ((param: T) => Rules<D>)
  ) => (param: T) => Rules<D>
  /** `setup`/`ready`/`check` listener on every request's instance. */
  hook: InstanceFactory<D>['hook']
  /** Like `hook`, first emitting request only. */
  hookOnce: InstanceFactory<D>['hookOnce']
  $inferDefinition: D
  $inferPath: RulesPaths<D>
}

/**
 * `createPermix<D>()`: call `setup()` yourself, check synchronously. Rendering
 * only: route handlers and server actions get a new instance per call, so
 * `check()` throws `PermixNotReadyError` even after `setup()`.
 */
export interface NextPermix<D extends Definition> extends NextPermixBase<D> {
  setup: (rules: Rules<D>) => void
  check: PermixCore<D>['check']
  /** For `PermixHydrate`. */
  dehydrate: () => DehydratedState<D>
  get: () => PermixCore<D>
  /** `null` before `setup()`. */
  getRules: () => Rules<D> | null
}

/**
 * `createPermix<D>(rules)`: resolves rules on first use, so methods are async.
 * Once per request while rendering; once per call in route handlers/actions.
 */
export interface NextAsyncPermix<
  D extends Definition,
> extends NextPermixBase<D> {
  check: (...args: CheckArgs<D>) => Promise<boolean>
  /** For `PermixHydrate`. */
  dehydrate: () => Promise<DehydratedState<D>>
  /** Ready core instance: one `await`, then sync checks. */
  get: () => Promise<PermixCore<D>>
  getRules: () => Promise<Rules<D>>
}

/**
 * Per-request Permix for the Next.js App Router, backed by React `cache()`: one
 * instance per render, isolated across requests; outside a render (route
 * handlers, server actions) every call gets a new instance.
 *
 * With `rules`, resolves them on first use (once per request while rendering,
 * once per call elsewhere, re-firing `setup`/`ready` hooks); methods are async
 * and reject with `PermixError` if called inside the `rules` callback.
 *
 * Without `rules`, call `setup()` and check synchronously. Rendering only:
 * layouts and pages render in parallel, so check only in or below the component
 * that called `setup()`; use a rules callback in route handlers/actions.
 *
 * @link https://permix.letstri.dev/docs/integrations/next
 */
// No-arg overload last: `ReturnType<typeof createPermix<D>>` reads it and must stay sync.
export function createPermix<D extends Definition>(
  rules: () => MaybePromise<Rules<D>>
): NextAsyncPermix<D>
export function createPermix<D extends Definition>(): NextPermix<D>
export function createPermix<D extends Definition>(
  rules?: () => MaybePromise<Rules<D>>
): NextPermix<D> | NextAsyncPermix<D> {
  const { create, hook, hookOnce } = createInstanceFactory<D>()

  // Shared within a render, isolated per request; fresh per call outside a render.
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

  // State being set up, for user calls during setup (rules callback, `setup`/
  // `ready` hooks). Outside a render `getState()` is fresh per call, so without
  // this those calls would restart setup forever.
  const settingUp = createAsyncContext<RequestState<D>>()

  function get(): Promise<PermixCore<D>> {
    const inSetup = settingUp?.getStore()
    const state = inSetup ?? getState()

    // Inside the rules callback it would wait on itself forever: fail loudly.
    if (inSetup?.resolving) {
      return Promise.reject(
        new PermixError(
          'Do not use the permix/next helper inside its own rules function: it waits for those rules. Read what you need (e.g. the session) directly.'
        )
      )
    }

    // Set before user code runs so re-entrant calls in the render reuse it.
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
