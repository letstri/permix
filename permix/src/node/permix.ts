import type { IncomingMessage, ServerResponse } from 'node:http'

import { PermixNotFoundError } from '../core'
import { createAdapter, toNextError } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

export type NextFunction = (err?: unknown) => MaybePromise<void>

export type Handler = (
  req: IncomingMessage,
  res: ServerResponse,
  next: NextFunction
) => Promise<void>

/** Context passed to a `setupMiddleware` callback. */
export interface SetupContext {
  req: IncomingMessage
  res: ServerResponse
}

/** Context passed to `onForbidden`. */
export interface MiddlewareContext extends SetupContext {
  next: NextFunction
}

export interface PermixOptions<D extends Definition> {
  /** Called on denial. Default: 403 `{ error: 'Forbidden' }`. */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<void>
}

/** Avoids unhandled-rejection reports before the middleware awaits (rethrows) it. */
function markHandled(promise: Promise<unknown>): void {
  promise.catch(() => {
    // Rethrown where awaited.
  })
}

function buildPermix<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
) {
  const adapter = createAdapter<D, IncomingMessage, string | symbol>(
    () => key,
    (req, key) => Reflect.get(req, key)
  )

  // Failures go to `next(error)`, like Express. `next()` is outside the `try`
  // so downstream errors aren't re-forwarded.
  function setupMiddleware(
    callbackOrRules:
      | ((context: SetupContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): Handler {
    return async (req, res, next) => {
      try {
        Reflect.set(
          req,
          key,
          await adapter.setup(callbackOrRules, { req, res })
        )
      } catch (error) {
        await next(toNextError(error))
        return
      }
      await next()
    }
  }

  const checkMiddleware: (...args: CheckArgs<D>) => Handler =
    (...args) =>
    async (req, res, next) => {
      const permix = adapter.get(req)

      if (!permix) {
        await next(new PermixNotFoundError(key))
        return
      }

      // If `onForbidden` calls `next`, later errors aren't forwarded (else
      // `next` runs twice). Its continuation is awaited even if not returned.
      const forwarded: Promise<void>[] = []
      const forbiddenNext: NextFunction = (error) => {
        const continuation = (async () => next(error))()
        markHandled(continuation)
        forwarded.push(continuation)
        return continuation
      }

      try {
        if (!permix.check(...args)) {
          await adapter.forbid(
            args,
            { req, res, next: forbiddenNext },
            {
              onForbidden: options.onForbidden,
              fallback: ({ res }) => {
                if (res.headersSent) {
                  res.end()
                  return
                }
                res.statusCode = 403
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ error: 'Forbidden' }))
              },
              handled: () => true,
            }
          )
          await Promise.all(forwarded)
          return
        }
      } catch (error) {
        if (forwarded.length) {
          await Promise.all(forwarded)
          throw error
        }
        await next(toNextError(error))
        return
      }

      await next()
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
 * Middleware factory for raw Node.js HTTP servers. Request key defaults to a
 * unique `Symbol('permix')` per factory (see `.contextKey()`).
 *
 * @link https://permix.letstri.dev/docs/integrations/node
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
): NodePermix<D> {
  return createFactory<D>(Symbol('permix'), options)
}

function createFactory<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
): NodePermix<D> {
  return Object.assign(buildPermix<D>(key, options), {
    contextKey: (newKey: string | symbol) => createFactory<D>(newKey, options),
  })
}

export type NodePermix<D extends Definition> = ReturnType<
  typeof buildPermix<D>
> & {
  /**
   * New independent factory (same options) storing the instance under
   * `newKey`. Hooks aren't shared: register them on the returned factory.
   */
  contextKey: (newKey: string | symbol) => NodePermix<D>
}
