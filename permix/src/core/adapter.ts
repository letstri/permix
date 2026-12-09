import type { MaybePromise } from '../utils'
import type { CheckArgs, CheckContext } from './check'
import { createCheckContext } from './check'
import type { Definition } from './definitions'
import { PermixError, PermixNotFoundError } from './errors'
import { createHooks } from './hooks'
import type { Permix, PermixHooks, Rules, RulesPaths } from './permix'
import { createPermix } from './permix'
import { createTemplate } from './template'

/**
 * `next(error)` with a falsy `error` reads as success, so a rule or callback
 * that throws `undefined` (or `null`, `0`, `''`) must not be forwarded as is.
 */
export function toNextError(error: unknown): unknown {
  if (error) {
    return error
  }
  const wrapped = new PermixError(`A value of ${String(error)} was thrown.`)
  wrapped.cause = error
  return wrapped
}

/**
 * Adapter-level hooks plus a factory for per-request instances that forward
 * their `setup`, `ready` and `check` events to them.
 */
export function createInstanceFactory<D extends Definition>() {
  const hooks = createHooks<PermixHooks<D>>()

  function create(rules?: Rules<D>): Permix<D> {
    const instance = createPermix<D>()
    instance.hook('setup', () => {
      hooks.callHook('setup')
    })
    instance.hook('ready', () => {
      hooks.callHook('ready')
    })
    instance.hook('check', (context) => {
      hooks.callHook('check', context)
    })
    if (rules) {
      instance.setup(rules)
    }
    return instance
  }

  return {
    create,
    hook: hooks.hook,
    hookOnce: hooks.hookOnce,
  }
}

/**
 * Shared core of the server adapters. `read` returns the instance stored on a
 * framework request or context object under `key`.
 */
export function createAdapter<
  D extends Definition,
  Source,
  Key extends string | symbol,
>(
  resolveKey: () => Key,
  read: (source: Source, key: Key) => Permix<D> | null | undefined
) {
  const { create, hook, hookOnce } = createInstanceFactory<D>()

  /**
   * Returns the request-scoped Permix instance, or `null` when it was not set
   * up for this request.
   */
  function get(source: Source): Permix<D> | null {
    return read(source, resolveKey()) ?? null
  }

  /**
   * Like `get`, but throws {@link PermixNotFoundError} when the instance is
   * missing.
   */
  function getOrThrow(source: Source): Permix<D> {
    const instance = get(source)
    if (!instance) {
      throw new PermixNotFoundError(resolveKey())
    }
    return instance
  }

  function getRules(source: Source): Rules<D> | null {
    return get(source)?.getRules() ?? null
  }

  async function setup<Context>(
    callbackOrRules: ((context: Context) => MaybePromise<Rules<D>>) | Rules<D>,
    context: Context
  ): Promise<Permix<D>> {
    return create(
      typeof callbackOrRules === 'function'
        ? await callbackOrRules(context)
        : callbackOrRules
    )
  }

  /**
   * Runs `onForbidden` for a denied check and fails closed: when `handled`
   * says it produced no denial, `fallback` (the default forbidden response)
   * runs instead, so the route handler is never reached.
   */
  async function forbid<Params extends object, Result>(
    args: CheckArgs<D>,
    params: Params,
    {
      onForbidden,
      fallback,
      handled = (result) => result !== undefined,
    }: {
      onForbidden?: (params: CheckContext<D> & Params) => MaybePromise<Result>
      fallback: (params: CheckContext<D> & Params) => MaybePromise<Result>
      handled?: (result: Result) => boolean
    }
  ): Promise<Result> {
    const forbiddenParams = { ...params, ...createCheckContext<D>(...args) }
    const result = await (onForbidden ?? fallback)(forbiddenParams)
    return handled(result) ? result : await fallback(forbiddenParams)
  }

  function expose<Members extends object>(members: Members) {
    return {
      ...members,
      template<T = void>(rules: Rules<D> | ((param: T) => Rules<D>)) {
        return createTemplate<D, T>(rules)
      },
      hook,
      hookOnce,
      get key() {
        return resolveKey()
      },
      $inferDefinition: undefined as unknown as D,
      $inferPath: undefined as unknown as RulesPaths<D>,
    }
  }

  return {
    create,
    setup,
    get,
    getOrThrow,
    getRules,
    forbid,
    expose,
  }
}
