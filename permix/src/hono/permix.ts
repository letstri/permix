import type { Context, MiddlewareHandler } from 'hono'
import { createMiddleware } from 'hono/factory'

import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

export interface MiddlewareContext {
  c: Context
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

// Hono's TypeScript types for `c.get`/`c.set` only accept strings, but the
// runtime store handles symbols too — cast here to keep types happy.
function keyToString(key: string | symbol): string {
  return key as string
}

function buildPermix<D extends Definition>(
  resolveKey: () => string | symbol,
  options: PermixOptions<D> = {}
) {
  const adapter = createAdapter<D, Context, string | symbol>(
    resolveKey,
    (c, key) => c.get(keyToString(key))
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: MiddlewareContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): MiddlewareHandler {
    return createMiddleware(async (c, next) => {
      c.set(
        keyToString(resolveKey()),
        await adapter.setup(callbackOrRules, { c })
      )
      await next()
    })
  }

  const checkMiddleware: (...args: CheckArgs<D>) => MiddlewareHandler = (
    ...args
  ) =>
    createMiddleware(async (c, next) => {
      if (!adapter.getOrThrow(c).check(...args)) {
        return await adapter.forbid(
          args,
          { c },
          {
            onForbidden: options.onForbidden,
            fallback: ({ c }) => c.json({ error: 'Forbidden' }, 403),
          }
        )
      }

      await next()
    })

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
 * Use `.contextKey('name')` to set a custom context key (defaults to a unique
 * `Symbol('permix')`).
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

/** Return type of {@link createPermix}. */
export type HonoPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
