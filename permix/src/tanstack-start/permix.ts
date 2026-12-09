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
 * Request middleware server options {@link createSetupHandler} needs. Structural
 * so it stays assignable across TanStack Start versions (peer `>=1`).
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
   * Called when `checkMiddleware` denies. Default: throw `PermixForbiddenError`
   * (`status: 403`) and set the server function's response status to `403`.
   * Throw a `redirect()`, `Response`, or your own error to customise.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<FunctionServerResultWithContext<any, any, any, any, any>>
}

/** Returned by `checkMiddleware`; use in `createServerFn().middleware()` or `createStart({ functionMiddleware })`. */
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
 * Start serializes function middleware throws with the response status (`200`
 * unless set), ignoring `PermixForbiddenError.status`. Set `403` only when the
 * request is this server function's HTTP call, not an SSR page calling it.
 * `@tanstack/react-start/server` is imported lazily: a static import would pull
 * it into client bundles.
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
    // No response to update outside the Start server runtime.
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
   * Server handler behind {@link setupMiddleware}, for your own
   * `createMiddleware().server(...)`. Use it when the callback imports
   * server-only code: Start strips `.server()` bodies only when written in your
   * source, so imports inside `setupMiddleware()` leak to the client (`Buffer is
   * not defined`, externalized `node:` warnings).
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
   * Request middleware: creates a request-scoped instance, runs `setup()`, stores
   * it in server context. Register in `createStart({ requestMiddleware })` or on
   * server routes. For server-only imports in the callback use {@link createSetupHandler}.
   */
  function setupMiddleware(
    callbackOrRules:
      | ((context: SetupContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ) {
    return createMiddleware().server(createSetupHandler(callbackOrRules))
  }

  /** Function middleware that checks a permission before the server function handler. */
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

        // Resolves only with `onForbidden`'s `next()` result; otherwise throws 403.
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

  /** Serialize the request's permission state for client hydration. */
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
 * Per-request Permix for TanStack Start: one instance per request, shared via
 * server context across middleware, server routes, server functions and router.
 * `.contextKey('name')` returns a new factory with a custom key (default
 * `'__permix'`); call it before registering hooks.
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
   * New independent factory using `newKey`; original keeps its key. Options carry
   * over, hooks do not: call before registering hooks.
   */
  contextKey: (newKey: string) => TanStackStartPermix<D>
}
