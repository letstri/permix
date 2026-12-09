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
  /**
   * Called when a `checkMiddleware` denies the request. Defaults to a 403 JSON
   * response of `{ error: 'Forbidden' }`.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<void>
}

/**
 * Keeps a rejection from being reported as unhandled before the middleware
 * awaits the promise, which still rethrows it there.
 */
function markHandled(promise: Promise<unknown>): void {
  promise.catch(() => {
    // Observed where the promise is awaited.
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

  // Every failure goes to `next(error)`, like Express. `next()` itself runs
  // outside the `try` so errors from downstream handlers are not re-forwarded.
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

      // `onForbidden` may call `next` itself; errors after that are not ours
      // to forward, or `next` would run twice. Its continuation is awaited
      // even when `onForbidden` does not return it.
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
 * Create a middleware factory that wires Permix into raw Node.js HTTP servers.
 *
 * `.contextKey('name')` returns a new factory with a custom request key
 * (the default is a unique `Symbol('permix')` per factory).
 *
 * @example
 * ```ts
 * import http from 'node:http'
 * import { createPermix } from 'permix/node'
 *
 * const permix = createPermix<{
 *   post: ['create', 'read']
 * }>()
 *
 * const setupPermix = permix.setupMiddleware(({ req }) => ({
 *   post: { create: true, read: true },
 * }))
 *
 * http.createServer(async (req, res) => {
 *   await setupPermix(req, res, () => {})
 *   permix.getOrThrow(req).check('post.read') // true
 *   res.end('ok')
 * }).listen(3000)
 * ```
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
   * Return a new, independent factory (same options) that stores the
   * request-scoped instance under `newKey`. This factory keeps its own key.
   * Hooks are not shared between the two, so call `.contextKey()` first and
   * register hooks on the factory it returns.
   */
  contextKey: (newKey: string | symbol) => NodePermix<D>
}
