import type { Handler, NextFunction, Request, Response } from 'express'

import { PermixNotFoundError } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

export interface MiddlewareContext {
  req: Request
  res: Response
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
  resolveKey: () => string | symbol,
  options: PermixOptions<D> = {}
) {
  const adapter = createAdapter<D, ExpressRequest, string | symbol>(
    resolveKey,
    (req, key) => Reflect.get(req, key)
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: MiddlewareContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): Handler {
    // Express 4 ignores rejected promises, so failures must reach `next(error)`.
    return async (req, res, next) => {
      try {
        Reflect.set(
          req,
          resolveKey(),
          await adapter.setup(callbackOrRules, { req, res, next })
        )
      } catch (error) {
        next(error)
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
        next(new PermixNotFoundError(resolveKey()))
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
        next(error)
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
 * Use `.contextKey('name')` to set a custom request key (defaults to a unique
 * `Symbol('permix')`).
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

export type ExpressPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
