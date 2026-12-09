import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import { PermixError } from '../core/errors'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

export type NextFunction = () => MaybePromise<Response>

/**
 * Fetch middleware for [srvx](https://srvx.h3.dev/guide/middleware) and other
 * web-standard servers.
 */
export type Middleware = (
  req: Request,
  next: NextFunction
) => MaybePromise<Response>

/** `setupMiddleware` callback argument. */
export interface SetupContext {
  req: Request
}

export interface MiddlewareContext extends SetupContext {
  next: NextFunction
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called on denial. Default (also used if it returns a non-`Response`):
   * 403 `{ error: 'Forbidden' }`.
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
      // Fails for getter-only `Request` keys (`url`, `headers`, …).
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

      // `handled` ensures a `Response`; anything else got the fallback.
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
 * Middleware factory for web-standard `(req, next) => Response` handlers
 * ([srvx](https://github.com/h3js/srvx) etc.). Request key defaults to a
 * unique `Symbol('permix')` per factory (see `.contextKey()`).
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
   * New independent factory (same options) storing the instance under
   * `newKey`. Hooks aren't shared: register them on the returned factory.
   */
  contextKey: (newKey: string | symbol) => ServerPermix<D>
}
