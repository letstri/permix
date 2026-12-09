import type {
  FunctionMiddlewareAfterServer,
  FunctionMiddlewareServerNextFn,
  FunctionServerResultWithContext,
} from '@tanstack/react-start'
import { createMiddleware } from '@tanstack/react-start'

import type { Permix as PermixCore } from '../core'
import { PermixForbiddenError } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { DehydratedState } from '../core/rules'
import type { MaybePromise } from '../utils'

export interface SetupContext {
  request: Request
}

/**
 * The subset of TanStack Start's request middleware server options that
 * {@link createSetupHandler} needs. Kept structural so the handler stays
 * assignable across TanStack Start versions (peer dependency is `>=1`).
 */
export interface SetupHandlerContext {
  request: Request
  next: (options: { context: Record<string | symbol, unknown> }) => any
}

export interface MiddlewareContext {
  // eslint-disable-next-line typescript/no-empty-object-type
  next: FunctionMiddlewareServerNextFn<{}, unknown, undefined>
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called when a `checkMiddleware` denies the request. By default a
   * `PermixForbiddenError` (with `status: 403`) is thrown and the server
   * function's HTTP response status is set to `403`.
   *
   * Throw a `redirect()` / `Response`, or your own error here to customise the
   * behaviour.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<FunctionServerResultWithContext<any, any, any, any, any>>
}

/**
 * The function middleware `checkMiddleware` returns. Use it in
 * `createServerFn().middleware([...])` or
 * `createStart({ functionMiddleware: [...] })`.
 */
// eslint-disable-next-line typescript/no-empty-object-type
export type CheckMiddleware = FunctionMiddlewareAfterServer<
  {},
  unknown,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined
>

// eslint-disable-next-line typescript/no-empty-object-type
type CheckMiddlewareResult = FunctionServerResultWithContext<
  {},
  unknown,
  undefined,
  undefined,
  undefined
>

/**
 * TanStack Start catches what function middleware throws and serializes it
 * with the response status, `200` unless set, so the `status` on
 * `PermixForbiddenError` is not read there. Set `403` when the request is the
 * HTTP call of this server function, not a page that called it during SSR.
 *
 * `@tanstack/react-start/server` is server-only: a static import would pull
 * it into client bundles, so it is loaded when a denial happens.
 */
async function setForbiddenStatus(serverFnId: string | undefined) {
  if (!serverFnId) {
    return
  }
  try {
    const { getRequest, setResponseStatus } =
      await import('@tanstack/react-start/server')
    const { pathname } = new URL(getRequest().url)
    if (pathname.split('/').includes(serverFnId)) {
      setResponseStatus(403)
    }
  } catch {
    // Outside the Start server runtime there is no response to update.
  }
}

function buildPermix<D extends Definition>(
  key: string,
  options: PermixOptions<D>
) {
  const resolveKey = () => key

  const adapter = createAdapter<
    D,
    Record<string | symbol, unknown> | null | undefined,
    string | symbol
  >(resolveKey, (context, key) => context?.[key] as PermixCore<D> | undefined)

  /**
   * Build the server handler used by {@link setupMiddleware}, for passing to
   * your own `createMiddleware().server(...)` call.
   *
   * Prefer `setupMiddleware()` unless the callback reaches for server-only
   * imports (a database client, an auth library, `node:` builtins). TanStack
   * Start strips `.server()` bodies from the client bundle by matching
   * `createMiddleware().server(...)` **in your own source**. It cannot see the
   * `.server()` call hidden inside `setupMiddleware()`, so those imports stay
   * in the client graph and surface as `Buffer is not defined` or externalized
   * `node:` module warnings in the browser.
   *
   * Writing the `.server()` boundary yourself puts the callback where the
   * compiler can strip it.
   *
   * @example
   * ```ts
   * import { createMiddleware } from '@tanstack/react-start'
   * import { auth } from './lib/auth'
   * import { permix } from './lib/permix'
   *
   * export const permixMiddleware = createMiddleware().server(
   *   permix.createSetupHandler(async ({ request }) => {
   *     const session = await auth.api.getSession({ headers: request.headers })
   *     return { post: { create: !!session, read: true } }
   *   }),
   * )
   * ```
   *
   * @link https://permix.letstri.dev/docs/integrations/tanstack-start#server-only-imports-in-the-setup-callback
   */
  function createSetupHandler(
    callbackOrRules:
      | ((context: SetupContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ) {
    return async ({ next, request }: SetupHandlerContext): Promise<any> =>
      next({
        context: {
          [resolveKey()]: await adapter.setup(callbackOrRules, { request }),
        },
      })
  }

  /**
   * TanStack Start middleware that creates a request-scoped Permix instance,
   * calls `setup()` with the resolved rules, and stores it in the server context.
   *
   * Register it globally via `createStart({ requestMiddleware: [...] })` so it
   * runs for every request, or attach it to specific server routes.
   *
   * If the callback imports server-only code, use {@link createSetupHandler}
   * instead so TanStack Start can strip it from the client bundle.
   */
  function setupMiddleware(
    callbackOrRules:
      | ((context: SetupContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ) {
    return createMiddleware().server(createSetupHandler(callbackOrRules))
  }

  /**
   * TanStack Start middleware that enforces a permission check before the
   * server function handler runs.
   *
   * @example
   * ```ts
   * export const createPost = createServerFn({ method: 'POST' })
   *   .middleware([permix.checkMiddleware('post.create')])
   *   .handler(() => { ... })
   * ```
   */
  function checkMiddleware(...args: CheckArgs<D>): CheckMiddleware {
    return createMiddleware({ type: 'function' }).server(
      async ({
        next,
        context,
        serverFnMeta,
      }): Promise<CheckMiddlewareResult> => {
        if (adapter.getOrThrow(context).check(...args)) {
          return await next()
        }

        // `forbid` only resolves with a result `onForbidden` produced (from
        // `next()`); everything else throws the default 403.
        return (await adapter.forbid(
          args,
          { next },
          {
            onForbidden: options.onForbidden,
            fallback: async () => {
              await setForbiddenStatus(serverFnMeta?.id)
              throw new PermixForbiddenError()
            },
          }
        )) as CheckMiddlewareResult
      }
    )
  }

  /**
   * Serialize the request's permission state for client hydration.
   */
  function dehydrate(
    context: Record<string | symbol, unknown> | null | undefined
  ): DehydratedState<D> {
    return adapter.getOrThrow(context).dehydrate()
  }

  return adapter.expose({
    setupMiddleware,
    createSetupHandler,
    checkMiddleware,
    get: adapter.get,
    getOrThrow: adapter.getOrThrow,
    dehydrate,
    getRules: adapter.getRules,
  })
}

/**
 * Create a per-request Permix helper for TanStack Start.
 *
 * Uses TanStack Start's per-request server context to share a single Permix
 * instance across global middleware, server routes, server functions, and the
 * router for the lifetime of each request.
 *
 * Use `.contextKey('name')` to get a factory with a custom context key
 * (defaults to `'__permix'`). It returns a new factory, so call it before
 * registering hooks.
 *
 * @example
 * ```ts
 * // lib/permix.ts
 * import { createPermix } from 'permix/tanstack-start'
 *
 * export const permix = createPermix<{
 *   post: ['create', 'read', 'update', 'delete']
 * }>()
 * ```
 *
 * ```ts
 * // src/start.ts
 * import { createStart } from '@tanstack/react-start'
 * import { getSession } from './lib/auth'
 * import { permix } from './lib/permix'
 *
 * export const startInstance = createStart(() => ({
 *   requestMiddleware: [
 *     permix.setupMiddleware(async ({ request }) => {
 *       const session = await getSession(request)
 *       return {
 *         post: {
 *           create: !!session,
 *           read: true,
 *           update: session?.role === 'admin',
 *           delete: session?.role === 'admin',
 *         },
 *       }
 *     }),
 *   ],
 * }))
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/tanstack-start
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
): TanStackStartPermix<D> {
  return createFactory('__permix', options)
}

function createFactory<D extends Definition>(
  key: string,
  options: PermixOptions<D>
): TanStackStartPermix<D> {
  return {
    ...buildPermix<D>(key, options),
    contextKey: (newKey) => createFactory(newKey, options),
  }
}

/** Return type of {@link createPermix}. */
export type TanStackStartPermix<D extends Definition> = ReturnType<
  typeof buildPermix<D>
> & {
  /**
   * Returns a new, independent factory that stores the instance under
   * `newKey`. The original factory keeps its key. Options carry over; hooks
   * registered on the original do not, so call `.contextKey()` before
   * registering hooks.
   */
  contextKey: (newKey: string) => TanStackStartPermix<D>
}
