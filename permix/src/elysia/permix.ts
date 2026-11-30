import type { Context } from 'elysia'

import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

export interface MiddlewareContext {
  context: Context
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called when a `checkMiddleware` denies the request. Defaults to a 403 JSON
   * response of `{ error: 'Forbidden' }`.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<any>
}

function buildPermix<D extends Definition>(
  resolveKey: () => string | symbol,
  options: PermixOptions<D> = {}
) {
  const adapter = createAdapter<D, Context, string | symbol>(
    resolveKey,
    (context, key) => Reflect.get(context.store, key)
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: MiddlewareContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ) {
    return async (context: Context) => {
      Reflect.set(
        context.store,
        resolveKey(),
        await adapter.setup(callbackOrRules, { context })
      )
    }
  }

  const checkMiddleware: (
    ...args: CheckArgs<D>
  ) => (context: Context) => MaybePromise<any> =
    (...args) =>
    async (context) => {
      if (!adapter.getOrThrow(context).check(...args)) {
        // `beforeHandle` returning `undefined` runs the handler.
        return await adapter.forbid(
          args,
          { context },
          {
            onForbidden: options.onForbidden,
            fallback: ({ context }) => {
              context.set.status = 'Forbidden'
              return { error: 'Forbidden' }
            },
          }
        )
      }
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
 * Create a middleware factory that wires Permix into Elysia routes.
 *
 * Use `.contextKey('name')` to set a custom context key (defaults to a unique
 * `Symbol('permix')`).
 *
 * @example
 * ```ts
 * import { Elysia } from 'elysia'
 * import { createPermix } from 'permix/elysia'
 *
 * const permix = createPermix<{
 *   post: ['create', 'read']
 * }>()
 *
 * new Elysia()
 *   .onBeforeHandle(permix.setupMiddleware(({ context }) => ({
 *     post: { create: true, read: true },
 *   })))
 *   .onBeforeHandle('/posts', permix.checkMiddleware('post.read'))
 *   .get('/posts', () => ({ ok: true }))
 *   .listen(3000)
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/elysia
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

export type ElysiaPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
