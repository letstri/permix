import type { Handler, NextFunction, Request, Response } from 'express'

import { PermixNotFoundError } from '../core'
import { createAdapter, toNextError } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

/** Context passed to a `setupMiddleware` callback. */
export interface SetupContext {
  req: Request
  res: Response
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

// Keeps `Request` nameable in emitted declarations (TS2883).
type ExpressRequest = Request

function buildPermix<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
) {
  const adapter = createAdapter<D, ExpressRequest, string | symbol>(
    () => key,
    (req, key) => Reflect.get(req, key)
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: SetupContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): Handler {
    // Express 4 ignores rejected promises, so failures must reach `next(error)`.
    return async (req, res, next) => {
      try {
        Reflect.set(
          req,
          key,
          await adapter.setup(callbackOrRules, { req, res })
        )
      } catch (error) {
        next(toNextError(error))
        return
      }
      next()
    }
  }

  const checkMiddleware: (...args: CheckArgs<D>) => Handler =
    (...args) =>
    async (req, res, next) => {
      const permix = adapter.get(req)

      if (!permix) {
        next(new PermixNotFoundError(key))
        return
      }

      try {
        if (!permix.check(...args)) {
          await adapter.forbid(
            args,
            { req, res, next },
            {
              onForbidden: options.onForbidden,
              fallback: ({ res }) => {
                res.status(403).json({ error: 'Forbidden' })
              },
              handled: () => true,
            }
          )
          return
        }
      } catch (error) {
        next(toNextError(error))
        return
      }

      next()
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
 * Create a middleware factory that wires Permix into Express routes.
 *
 * `.contextKey('name')` returns a new factory with a custom request key
 * (the default is a unique `Symbol('permix')` per factory).
 *
 * @example
 * ```ts
 * import express from 'express'
 * import { createPermix } from 'permix/express'
 *
 * const permix = createPermix<{
 *   post: ['create', 'read']
 * }>()
 *
 * const app = express()
 * app.use(permix.setupMiddleware(({ req }) => ({
 *   post: { create: !!req.user, read: true },
 * })))
 *
 * app.get('/posts', permix.checkMiddleware('post.read'), (req, res) => {
 *   res.json({ ok: true })
 * })
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/express
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
): ExpressPermix<D> {
  return createFactory<D>(Symbol('permix'), options)
}

function createFactory<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
): ExpressPermix<D> {
  return Object.assign(buildPermix<D>(key, options), {
    contextKey: (newKey: string | symbol) => createFactory<D>(newKey, options),
  })
}

export type ExpressPermix<D extends Definition> = ReturnType<
  typeof buildPermix<D>
> & {
  /**
   * Return a new, independent factory (same options) that stores the
   * request-scoped instance under `newKey`. This factory keeps its own key.
   * Hooks are not shared between the two, so call `.contextKey()` first and
   * register hooks on the factory it returns.
   */
  contextKey: (newKey: string | symbol) => ExpressPermix<D>
}
