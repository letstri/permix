import type { Context } from 'elysia'

import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Permix, Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

/** Elysia `Context`, `params` widened: scoped/global hooks run on any route. */
export type ElysiaContext = Omit<Context, 'params'> & {
  params: Record<string, string | undefined>
}

/**
 * Structural, so hooks fit local/scoped/global `onBeforeHandle` and route
 * `beforeHandle`.
 */
export type HookContext = Pick<Context, 'request' | 'set'>

export interface MiddlewareContext {
  context: ElysiaContext
}

export interface PermixOptions<D extends Definition> {
  /** Called on denial. Default: 403 `{ error: 'Forbidden' }`. */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<any>
}

function buildPermix<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
) {
  // Keyed by request: app-wide `context.store` would leak across requests.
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
      // Elysia passes the full context; the hook type names only what it needs.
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
 * Elysia hook factory. Context key defaults to a unique `Symbol('permix')`
 * per factory (see `.contextKey()`).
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
   * New independent factory (same options) storing the instance under
   * `newKey`. Hooks aren't shared: register them on the returned factory.
   */
  contextKey: (newKey: string | symbol) => ElysiaPermix<D>
}
