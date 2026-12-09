import type { Context, Env, MiddlewareHandler } from 'hono'
import { createMiddleware } from 'hono/factory'

import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

export interface MiddlewareContext<E extends Env = any> {
  c: Context<E>
}

export interface PermixOptions<D extends Definition, E extends Env = any> {
  /**
   * Called on denial. Default (also used if it returns a non-`Response`):
   * 403 `{ error: 'Forbidden' }`.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext<E>
  ) => MaybePromise<Response | undefined | void>
}

// Hono types `c.get`/`c.set` keys as strings; runtime accepts symbols too.
function keyToString(key: string | symbol): string {
  return key as string
}

function buildPermix<D extends Definition, E extends Env>(
  key: string | symbol,
  options: PermixOptions<D, E>
) {
  const adapter = createAdapter<D, Context, string | symbol>(
    () => key,
    (c, key) => c.get(keyToString(key))
  )

  /** Sets up the request instance; `Env` (here or on `createPermix`) types `c`. */
  function setupMiddleware<ME extends Env = E>(
    callbackOrRules:
      | ((context: MiddlewareContext<ME>) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): MiddlewareHandler<ME> {
    return createMiddleware<ME>(async (c, next) => {
      const instance = await adapter.setup(callbackOrRules, { c })
      // A typed `Env` restricts `c.set` to declared variables.
      const untyped: Context = c
      untyped.set(keyToString(key), instance)
      await next()
    })
  }

  /** Denies unless the check passes. Per-call `Env` must extend the factory's. */
  function checkMiddleware<ME extends E = E>(
    ...args: CheckArgs<D>
  ): MiddlewareHandler<ME> {
    return createMiddleware<ME>(async (c, next) => {
      if (!adapter.getOrThrow(c).check(...args)) {
        return await adapter.forbid(
          args,
          // `ME` extends the factory's `Env`, which types `onForbidden`.
          { c: c as Context as Context<E> },
          {
            onForbidden: options.onForbidden,
            fallback: ({ c }) => {
              // Assign, not just return: after `onForbidden` sets `c.res`,
              // Hono ignores returned responses.
              c.res = c.json({ error: 'Forbidden' }, 403)
              return c.res
            },
            handled: (result) => result instanceof Response,
          }
        )
      }

      await next()
    })
  }

  return adapter.expose({
    setupMiddleware,
    checkMiddleware,
    get: adapter.get,
    getOrThrow: adapter.getOrThrow,
    getRules: adapter.getRules,
  })
}

/**
 * Hono middleware factory. Context key defaults to a unique `Symbol('permix')`
 * per factory (see `.contextKey()`).
 *
 * @link https://permix.letstri.dev/docs/integrations/hono
 */
export function createPermix<D extends Definition, E extends Env = any>(
  options: PermixOptions<D, E> = {}
): HonoPermix<D, E> {
  return createFactory<D, E>(Symbol('permix'), options)
}

function createFactory<D extends Definition, E extends Env>(
  key: string | symbol,
  options: PermixOptions<D, E>
): HonoPermix<D, E> {
  return Object.assign(buildPermix<D, E>(key, options), {
    contextKey: (newKey: string | symbol) =>
      createFactory<D, E>(newKey, options),
  })
}

/** {@link createPermix} return type. */
export type HonoPermix<D extends Definition, E extends Env = any> = ReturnType<
  typeof buildPermix<D, E>
> & {
  /**
   * New independent factory (same options) storing the instance under
   * `newKey`. Hooks aren't shared: register them on the returned factory.
   */
  contextKey: (newKey: string | symbol) => HonoPermix<D, E>
}
