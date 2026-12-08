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

/**
 * The per-request (or, in the browser, per-router) context React Router
 * passes to middleware, loaders and actions.
 */
export type PermixRouterContext = Readonly<RouterContextProvider>

/**
 * The part of React Router's middleware, loader and action arguments Permix
 * reads. Pass the whole `args` object or `{ request, context }`.
 */
export interface RouteArgs {
  request: Request
  context: PermixRouterContext
}

/**
 * The arguments React Router passes to middleware: `request`, `url`,
 * `pattern`, `params` and `context`.
 */
export type MiddlewareArgs = Parameters<MiddlewareFunction>[0]

export interface PermixOptions<D extends Definition> {
  /**
   * Called when `checkMiddleware` or `checkOrThrow` denies a request. Throw a
   * `redirect()` or `data()` here to replace the default response.
   *
   * It must throw synchronously: an `async` callback (or one returning a
   * promise) is a type error, and a promise returned anyway (from an `any`
   * typed callback) throws a `PermixError` instead of being ignored. If it
   * returns without throwing, Permix still throws the default
   * `403 Forbidden` response, so a denied request never reaches the route.
   */
  // `void | undefined` (not plain `void`) so a function returning a promise
  // is not assignable: only an exact `void` return type skips the check.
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
  // React Router renders a thrown `data()` in the route's ErrorBoundary.
  // eslint-disable-next-line typescript/only-throw-error
  throw data('Forbidden', { status: 403, statusText: 'Forbidden' })
}

/**
 * Create a Permix helper for React Router (v8) framework, data and SPA modes.
 *
 * `setupMiddleware` builds a Permix instance per request and stores it in
 * React Router's `context`, where middleware, loaders and actions read it with
 * `getOrThrow(context)`.
 *
 * @example
 * ```ts
 * // app/lib/permix.ts
 * import { createPermix } from 'permix/react-router'
 *
 * export const permix = createPermix<{
 *   post: ['create', 'read', 'update', 'delete']
 * }>()
 * ```
 *
 * ```ts
 * // app/root.tsx
 * export const middleware: Route.MiddlewareFunction[] = [
 *   permix.setupMiddleware(async ({ request }) => {
 *     const session = await getSession(request)
 *     return { post: { create: !!session, read: true, update: false, delete: false } }
 *   }),
 * ]
 * ```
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

  // Synchronous on purpose: `checkOrThrow` must throw in the loader's own
  // stack, and an `onForbidden` redirect must not become a rejected promise.
  function deny(args: CheckArgs<D>, { request, context: c }: RouteArgs): never {
    // Typed as `unknown`: the declared return type can't stop a cast or `any`
    // callback from returning a promise at runtime.
    const onForbidden:
      | ((params: CheckContext<D> & RouteArgs) => unknown)
      | undefined = options.onForbidden
    const result = onForbidden?.({
      request,
      context: c,
      ...createCheckContext<D>(...args),
    })

    if (isThenable(result)) {
      // Handle the rejection so it can't crash the process, then report the
      // misuse instead of silently falling back to the default 403.
      Promise.resolve(result).catch(() => undefined)
      throw new PermixError(
        'onForbidden must throw synchronously (e.g. `throw redirect(...)`), not return a promise.'
      )
    }

    return forbidden()
  }

  /**
   * Middleware that creates a Permix instance for the request from the rules
   * you return and stores it in `context`. Add it to the root route's
   * `middleware` export so every route below can check permissions.
   *
   * The callback receives React Router's middleware arguments (`request`,
   * `context`, `params`, `url` and `pattern`).
   *
   * @example
   * ```ts
   * export const middleware: Route.MiddlewareFunction[] = [
   *   permix.setupMiddleware(async ({ request, context }) => {
   *     const user = context.get(userContext)
   *     return { post: { create: !!user, read: true } }
   *   }),
   * ]
   * ```
   */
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

  /**
   * Middleware that checks a permission before the route's loaders and
   * actions run. Denied requests throw `403 Forbidden` (or your
   * `onForbidden`).
   *
   * @example
   * ```ts
   * export const middleware: Route.MiddlewareFunction[] = [
   *   permix.checkMiddleware('post.create'),
   * ]
   * ```
   */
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

  /**
   * Check a permission inside a loader or action and throw `403 Forbidden`
   * (or your `onForbidden`) when it is denied. Use it for checks that need
   * entity data.
   *
   * @example
   * ```ts
   * export async function action({ request, context, params }: Route.ActionArgs) {
   *   const post = await getPost(params.id)
   *   permix.checkOrThrow({ request, context }, 'post.update', post)
   * }
   * ```
   */
  function checkOrThrow(route: RouteArgs, ...args: CheckArgs<D>): void {
    if (!adapter.getOrThrow(route.context).check(...args)) {
      deny(args, route)
    }
  }

  /**
   * Serialize the request's rules for `PermixHydrate`, usually from the root
   * loader.
   */
  function dehydrate(routerContext: PermixRouterContext): DehydratedState<D> {
    return adapter.getOrThrow(routerContext).dehydrate()
  }

  return adapter.expose({
    /**
     * The React Router context that holds the request's Permix instance. Set
     * it yourself in `getContext` to use Permix in client middleware and
     * loaders.
     */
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
