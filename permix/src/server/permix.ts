import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import { PermixError } from '../core/errors'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

export type NextFunction = () => MaybePromise<Response>

/**
 * Fetch middleware compatible with [srvx](https://srvx.h3.dev/guide/middleware)
 * and other web-standard server handlers.
 */
export type Middleware = (
  req: Request,
  next: NextFunction
) => MaybePromise<Response>

/** What a `setupMiddleware` callback receives. */
export interface SetupContext {
  req: Request
}

export interface MiddlewareContext extends SetupContext {
  next: NextFunction
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called when a `checkMiddleware` denies the request. Defaults to a 403 JSON
   * response of `{ error: 'Forbidden' }`, which is also sent when this
   * returns anything other than a `Response`.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<Response | undefined | void>
}

function buildPermix<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
) {
  const adapter = createAdapter<D, Request, string | symbol>(
    () => key,
    (req, key) => Reflect.get(req, key)
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: SetupContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): Middleware {
    return async (req, next) => {
      const instance = await adapter.setup(callbackOrRules, { req })
      // Getter-only `Request` properties (`url`, `headers`, …) reject the set.
      if (!Reflect.set(req, key, instance)) {
        throw new PermixError(
          `Cannot store the instance on the request under "${String(key)}". Pick a different contextKey.`
        )
      }
      return await next()
    }
  }

  const checkMiddleware: (...args: CheckArgs<D>) => Middleware =
    (...args) =>
    async (req, next) => {
      if (adapter.getOrThrow(req).check(...args)) {
        return await next()
      }

      // `handled` guarantees a `Response`: anything else got the fallback.
      return (await adapter.forbid(
        args,
        { req, next },
        {
          onForbidden: options.onForbidden,
          fallback: () =>
            new Response(JSON.stringify({ error: 'Forbidden' }), {
              status: 403,
              headers: { 'Content-Type': 'application/json' },
            }),
          handled: (result) => result instanceof Response,
        }
      )) as Response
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
 * Create a middleware factory that wires Permix into fetch-style request handlers.
 *
 * Middleware follows the web-standard `(req, next) => Response` pattern used by
 * [srvx](https://github.com/h3js/srvx) and similar runtimes.
 *
 * `.contextKey('name')` returns a new factory with a custom request key
 * (the default is a unique `Symbol('permix')` per factory).
 *
 * @example
 * ```ts
 * import { serve } from 'srvx'
 * import { createPermix } from 'permix/server'
 *
 * const permix = createPermix<Def>()
 *
 * serve({
 *   middleware: [
 *     permix.setupMiddleware(({ req }) => ({
 *       post: { create: true, read: true, update: false, delete: false },
 *     })),
 *   ],
 *   fetch(req) {
 *     return permix.checkMiddleware('post.create')(req, () =>
 *       Response.json({ ok: true }),
 *     )
 *   },
 * })
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/server
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
): ServerPermix<D> {
  return createFactory<D>(Symbol('permix'), options)
}

function createFactory<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
): ServerPermix<D> {
  return Object.assign(buildPermix<D>(key, options), {
    contextKey: (newKey: string | symbol) => createFactory<D>(newKey, options),
  })
}

export type ServerPermix<D extends Definition> = ReturnType<
  typeof buildPermix<D>
> & {
  /**
   * Return a new, independent factory (same options) that stores the
   * request-scoped instance under `newKey`. This factory keeps its own key.
   * Hooks are not shared between the two, so call `.contextKey()` first and
   * register hooks on the factory it returns.
   */
  contextKey: (newKey: string | symbol) => ServerPermix<D>
}
