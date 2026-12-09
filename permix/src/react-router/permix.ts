import type {
  MiddlewareFunction,
  RouterContext,
  RouterContextProvider,
} from 'react-router'
import { createContext, data } from 'react-router'

import type { Permix as PermixCore } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import { createCheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import { PermixError } from '../core/errors'
import type { Rules } from '../core/permix'
import type { DehydratedState } from '../core/rules'
import type { MaybePromise } from '../utils'

/** Per-request (browser: per-router) context passed to middleware, loaders and actions. */
export type PermixRouterContext = Readonly<RouterContextProvider>

/** Route args Permix reads; pass whole `args` or `{ request, context }`. */
export interface RouteArgs {
  request: Request
  context: PermixRouterContext
}

export type MiddlewareArgs = Parameters<MiddlewareFunction>[0]

export interface PermixOptions<D extends Definition> {
  /**
   * Called on deny by `checkMiddleware`/`checkOrThrow`; throw `redirect()` or
   * `data()` to replace the response. Must throw synchronously: async is a type
   * error, and a returned promise throws `PermixError`. Returning without
   * throwing still throws the default `403 Forbidden`.
   */
  // `void | undefined`, not `void`: rejects promise-returning functions.
  onForbidden?: (params: CheckContext<D> & RouteArgs) => void | undefined
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

function forbidden(): never {
  // Rendered by the route's ErrorBoundary.
  // eslint-disable-next-line typescript/only-throw-error
  throw data('Forbidden', { status: 403, statusText: 'Forbidden' })
}

/**
 * Permix for React Router v8 (framework, data, SPA modes). `setupMiddleware`
 * stores a per-request instance in `context`; read it with `getOrThrow(context)`.
 *
 * @link https://permix.letstri.dev/docs/integrations/react-router
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
) {
  const context: RouterContext<PermixCore<D> | null> =
    createContext<PermixCore<D> | null>(null)

  const adapter = createAdapter<D, PermixRouterContext, string>(
    () => 'permix',
    (source) => source.get(context)
  )

  // Sync so `checkOrThrow` throws in the loader's stack and an `onForbidden`
  // redirect is not a rejected promise.
  function deny(args: CheckArgs<D>, { request, context: c }: RouteArgs): never {
    // `unknown`: a cast or `any` callback can still return a promise.
    const onForbidden:
      | ((params: CheckContext<D> & RouteArgs) => unknown)
      | undefined = options.onForbidden
    const result = onForbidden?.({
      request,
      context: c,
      ...createCheckContext<D>(...args),
    })

    if (isThenable(result)) {
      // Swallow the rejection (no crash) and report misuse instead of a silent 403.
      Promise.resolve(result).catch(() => undefined)
      throw new PermixError(
        'onForbidden must throw synchronously (e.g. `throw redirect(...)`), not return a promise.'
      )
    }

    return forbidden()
  }

  /** Creates the request's instance from returned rules into `context`; add to the root route's `middleware`. */
  function setupMiddleware(
    callbackOrRules:
      | ((args: MiddlewareArgs) => MaybePromise<Rules<D>>)
      | Rules<D>
  ) {
    return async <Result>(
      args: MiddlewareArgs,
      next: () => Promise<Result>
    ): Promise<Result> => {
      args.context.set(context, await adapter.setup(callbackOrRules, args))

      return next()
    }
  }

  /** Checks before loaders/actions run; denied throws `403 Forbidden` or calls `onForbidden`. */
  function checkMiddleware(...args: CheckArgs<D>) {
    return async <Result>(
      route: RouteArgs,
      next: () => Promise<Result>
    ): Promise<Result> => {
      if (!adapter.getOrThrow(route.context).check(...args)) {
        deny(args, route)
      }

      return next()
    }
  }

  /** Check in a loader/action (e.g. with entity data); denied throws `403 Forbidden` or calls `onForbidden`. */
  function checkOrThrow(route: RouteArgs, ...args: CheckArgs<D>): void {
    if (!adapter.getOrThrow(route.context).check(...args)) {
      deny(args, route)
    }
  }

  /** Serialize rules for `PermixHydrate`, usually in the root loader. */
  function dehydrate(routerContext: PermixRouterContext): DehydratedState<D> {
    return adapter.getOrThrow(routerContext).dehydrate()
  }

  return adapter.expose({
    /** Router context holding the instance; set it in `getContext` for client middleware/loaders. */
    context,
    setupMiddleware,
    checkMiddleware,
    checkOrThrow,
    get: adapter.get,
    getOrThrow: adapter.getOrThrow,
    getRules: adapter.getRules,
    dehydrate,
  })
}

/** Return type of {@link createPermix}. */
export type ReactRouterPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
