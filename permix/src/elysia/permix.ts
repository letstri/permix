import type { Context } from 'elysia'

import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Permix, Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

/**
 * Elysia's `Context` as a hook sees it on any route: `params` is widened
 * because scoped and global hooks also run on routes without those params.
 */
export type ElysiaContext = Omit<Context, 'params'> & {
  params: Record<string, string | undefined>
}

/**
 * What the returned hooks read from Elysia. Kept structural so they fit
 * local, scoped and global `onBeforeHandle` and route `beforeHandle` alike.
 */
export type HookContext = Pick<Context, 'request' | 'set'>

export interface MiddlewareContext {
  context: ElysiaContext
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
  key: string | symbol,
  options: PermixOptions<D>
) {
  // Keyed by the request: `context.store` is shared by the whole app, so
  // storing the instance there would leak it into other (concurrent) requests.
  const instances = new WeakMap<Request, Map<string | symbol, Permix<D>>>()

  const adapter = createAdapter<D, HookContext, string | symbol>(
    () => key,
    (context, key) => instances.get(context.request)?.get(key)
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: MiddlewareContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): (context: HookContext) => Promise<void> {
    return async (context) => {
      // Elysia passes its full context; the hook type only names what it needs.
      const instance = await adapter.setup(callbackOrRules, {
        context: context as ElysiaContext,
      })
      let byKey = instances.get(context.request)
      if (!byKey) {
        byKey = new Map()
        instances.set(context.request, byKey)
      }
      byKey.set(key, instance)
    }
  }

  const checkMiddleware: (
    ...args: CheckArgs<D>
  ) => (context: HookContext) => Promise<any> =
    (...args) =>
    async (context) => {
      if (!adapter.getOrThrow(context).check(...args)) {
        // `beforeHandle` returning `undefined` runs the handler.
        return await adapter.forbid(
          args,
          { context: context as ElysiaContext },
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
 * `.contextKey('name')` returns a new factory with a custom context key
 * (the default is a unique `Symbol('permix')` per factory).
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
 *   .get('/posts', () => ({ ok: true }), {
 *     beforeHandle: permix.checkMiddleware('post.read'),
 *   })
 *   .listen(3000)
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/elysia
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
): ElysiaPermix<D> {
  return createFactory<D>(Symbol('permix'), options)
}

function createFactory<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
): ElysiaPermix<D> {
  return Object.assign(buildPermix<D>(key, options), {
    contextKey: (newKey: string | symbol) => createFactory<D>(newKey, options),
  })
}

export type ElysiaPermix<D extends Definition> = ReturnType<
  typeof buildPermix<D>
> & {
  /**
   * Return a new, independent factory (same options) that stores the
   * request-scoped instance under `newKey`. This factory keeps its own key.
   * Hooks are not shared between the two, so call `.contextKey()` first and
   * register hooks on the factory it returns.
   */
  contextKey: (newKey: string | symbol) => ElysiaPermix<D>
}
