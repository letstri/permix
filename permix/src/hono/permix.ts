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
   * Called when a `checkMiddleware` denies the request. Defaults to a 403 JSON
   * response of `{ error: 'Forbidden' }`, which is also sent when this
   * returns anything other than a `Response`.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext<E>
  ) => MaybePromise<Response | undefined | void>
}

// Hono's TypeScript types for `c.get`/`c.set` only accept strings, but the
// runtime store handles symbols too — cast here to keep types happy.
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

  /**
   * Middleware that sets up the request-scoped instance. Pass your app's
   * `Env` as the type argument (or to `createPermix`) to type `c`.
   */
  function setupMiddleware<ME extends Env = E>(
    callbackOrRules:
      | ((context: MiddlewareContext<ME>) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): MiddlewareHandler<ME> {
    return createMiddleware<ME>(async (c, next) => {
      const instance = await adapter.setup(callbackOrRules, { c })
      // A typed `Env` narrows `c.set` to the app's declared variables.
      const untyped: Context = c
      untyped.set(keyToString(key), instance)
      await next()
    })
  }

  /**
   * Middleware that denies the request unless the check passes. A per-call
   * `Env` must extend the factory's `Env`, which types `onForbidden`.
   */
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
              // Assign rather than only return: once `onForbidden` assigns
              // `c.res`, the context is finalized and Hono ignores a returned
              // response.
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
 * Create a middleware factory that wires Permix into Hono routes.
 *
 * `.contextKey('name')` returns a new factory with a custom context key
 * (the default is a unique `Symbol('permix')` per factory).
 *
 * @example
 * ```ts
 * import { Hono } from 'hono'
 * import { createPermix } from 'permix/hono'
 *
 * const permix = createPermix<{
 *   post: ['create', 'read']
 * }>()
 *
 * const app = new Hono()
 * app.use(permix.setupMiddleware(({ c }) => ({
 *   post: { create: true, read: true },
 * })))
 *
 * app.get('/posts', permix.checkMiddleware('post.read'), c => c.json({ ok: true }))
 * ```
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

/** Return type of {@link createPermix}. */
export type HonoPermix<D extends Definition, E extends Env = any> = ReturnType<
  typeof buildPermix<D, E>
> & {
  /**
   * Return a new, independent factory (same options) that stores the
   * request-scoped instance under `newKey`. This factory keeps its own key.
   * Hooks are not shared between the two, so call `.contextKey()` first and
   * register hooks on the factory it returns.
   */
  contextKey: (newKey: string | symbol) => HonoPermix<D, E>
}
