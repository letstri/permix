import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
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

export interface MiddlewareContext {
  req: Request
  next: NextFunction
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called when a `checkMiddleware` denies the request. Defaults to a 403 JSON
   * response of `{ error: 'Forbidden' }`.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<Response>
}

function buildPermix<D extends Definition>(
  resolveKey: () => string | symbol,
  options: PermixOptions<D> = {}
) {
  const adapter = createAdapter<D, Request, string | symbol>(
    resolveKey,
    (req, key) => Reflect.get(req, key)
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: MiddlewareContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): Middleware {
    return async (req, next) => {
      Reflect.set(
        req,
        resolveKey(),
        await adapter.setup(callbackOrRules, { req, next })
      )
      return await next()
    }
  }

  const checkMiddleware: (...args: CheckArgs<D>) => Middleware =
    (...args) =>
    async (req, next) => {
      if (adapter.getOrThrow(req).check(...args)) {
        return await next()
      }

      return await adapter.forbid(
        args,
        { req, next },
        {
          onForbidden: options.onForbidden,
          fallback: () =>
            new Response(JSON.stringify({ error: 'Forbidden' }), {
              status: 403,
              headers: { 'Content-Type': 'application/json' },
            }),
        }
      )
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
 * Call `.contextKey('name')` to set a custom request key. Omit it to use a
 * fresh `Symbol('permix')` as the default key.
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
) {
  let key: string | symbol = Symbol('permix')
  const permix = buildPermix<D>(() => key, options)

  return Object.assign(permix, {
    contextKey(newKey: string | symbol) {
      key = newKey
      return permix
    },
  })
}

export type ServerPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
