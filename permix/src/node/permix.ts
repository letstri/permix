import type { IncomingMessage, ServerResponse } from 'node:http'

import { PermixNotFoundError } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

type NextFunction = (err?: unknown) => void

export type Handler = (
  req: IncomingMessage,
  res: ServerResponse,
  next: NextFunction
) => Promise<void>

export interface MiddlewareContext {
  req: IncomingMessage
  res: ServerResponse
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

function buildPermix<D extends Definition>(
  resolveKey: () => string | symbol,
  options: PermixOptions<D> = {}
) {
  const adapter = createAdapter<D, IncomingMessage, string | symbol>(
    resolveKey,
    (req, key) => Reflect.get(req, key)
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: MiddlewareContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): Handler {
    return async (req, res, next) => {
      Reflect.set(
        req,
        resolveKey(),
        await adapter.setup(callbackOrRules, { req, res, next })
      )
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

      if (!permix.check(...args)) {
        await adapter.forbid(
          args,
          { req, res, next },
          {
            onForbidden: options.onForbidden,
            fallback: ({ res }) => {
              res.statusCode = 403
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: 'Forbidden' }))
            },
            handled: () => true,
          }
        )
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
 * Create a middleware factory that wires Permix into raw Node.js HTTP servers.
 *
 * Use `.contextKey('name')` to set a custom request key (defaults to a unique
 * `Symbol('permix')`).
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

export type NodePermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
