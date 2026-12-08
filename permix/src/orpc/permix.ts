import type {
  Context as OrpcContext,
  Meta as OrpcMeta,
  MiddlewareNextFn,
  MiddlewareOptions,
  MiddlewareResult,
  ORPCErrorConstructorMap,
} from '@orpc/server'
import { ORPCError, os } from '@orpc/server'

import type { Permix as PermixCore } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

/** What an oRPC middleware's `next()` returns. */
export type OrpcMiddlewareResult = MiddlewareResult<
  Record<PropertyKey, unknown>,
  unknown
>

/**
 * Parameters passed to `onForbidden`. `Context` and `Meta` are the second and
 * third type arguments of {@link createPermix}.
 */
export interface OrpcForbiddenParams<
  D extends Definition,
  Context extends OrpcContext = Record<string, unknown>,
  Meta extends OrpcMeta = OrpcMeta,
>
  extends
    CheckContext<D>,
    Omit<
      MiddlewareOptions<Context, unknown, ORPCErrorConstructorMap<any>, Meta>,
      'path' | 'next'
    > {
  /** The procedure's path, such as `['post', 'create']`. */
  procedurePath: readonly string[]
  /** The procedure's input. */
  input: unknown
  /** Runs the procedure anyway. Return its result to let the request through. */
  next: MiddlewareNextFn<unknown>
}

export interface PermixOptions<
  D extends Definition,
  Context extends OrpcContext = Record<string, unknown>,
  Meta extends OrpcMeta = OrpcMeta,
> {
  /**
   * Called when `checkMiddleware` denies a request. Throw your own error, or
   * return the result of `next()` to let the request through. Any other
   * return value (including `undefined`) throws the default `FORBIDDEN`
   * error.
   */
  onForbidden?: (
    params: OrpcForbiddenParams<D, Context, Meta>
  ) => OrpcMiddlewareResult | MaybePromise<void>
}

type OrpcPermixContext<D extends Definition, Key extends string> = {
  [P in Key]: PermixCore<D>
}

/**
 * The context `checkMiddleware` requires: the Permix slot plus the `Context`
 * `onForbidden` is typed with. The default `Record<string, unknown>` adds
 * nothing (intersecting it would reject procedures whose context is an
 * interface), so any procedure accepts the default factory's middleware.
 */
type OrpcRequiredContext<
  D extends Definition,
  Key extends string,
  Context extends OrpcContext,
> = OrpcPermixContext<D, Key> &
  (string extends keyof Context ? unknown : Context)

function buildPermix<
  D extends Definition,
  Key extends string,
  Context extends OrpcContext,
  Meta extends OrpcMeta,
>(key: Key, options: PermixOptions<D, Context, Meta>) {
  const adapter = createAdapter<
    D,
    Record<string, PermixCore<D> | undefined>,
    Key
  >(
    () => key,
    (context, key) => context[key]
  )

  const plugin = os.$context<OrpcRequiredContext<D, Key, Context>>()

  function setupContext(rules: Rules<D>): OrpcPermixContext<D, Key> {
    return { [key]: adapter.create(rules) } as OrpcPermixContext<D, Key>
  }

  function checkMiddleware(...args: CheckArgs<D>) {
    return plugin.middleware(async (opts, input) => {
      const context = opts.context as Record<string, PermixCore<D>>

      if (adapter.getOrThrow(context).check(...args)) {
        return await opts.next()
      }

      // Only a result produced by `next()` lets the request through; any
      // other return value falls back to the default FORBIDDEN error.
      const notCalled = Symbol('notCalled')
      let nextResult: unknown = notCalled
      const { path: procedurePath, next, ...rest } = opts
      const params = {
        ...rest,
        procedurePath,
        input,
        next: (async (...nextArgs: Parameters<typeof next>) => {
          nextResult = await next(...nextArgs)
          return nextResult
        }) as typeof next,
      } as unknown as Omit<
        OrpcForbiddenParams<D, Context, Meta>,
        'path' | 'data'
      >

      return (await adapter.forbid(args, params, {
        onForbidden: options.onForbidden,
        handled: (result) => result === nextResult,
        fallback: () => {
          throw new ORPCError('FORBIDDEN', {
            message: 'You do not have permission to perform this action',
          })
        },
      })) as Awaited<ReturnType<typeof next>>
    })
  }

  return adapter.expose({
    setupContext,
    checkMiddleware,
    getRules: adapter.getRules,
  })
}

/**
 * Return type of {@link createPermix}. `Key` is the context key the instance
 * is stored under (`'permix'` unless set with `.contextKey()`).
 */
export type OrpcPermix<
  D extends Definition,
  Key extends string = 'permix',
  Context extends OrpcContext = Record<string, unknown>,
  Meta extends OrpcMeta = OrpcMeta,
> = ReturnType<typeof buildPermix<D, Key, Context, Meta>> & {
  /**
   * Returns a new, independent factory that stores the instance under
   * `newKey` (its literal type is inferred). The original factory keeps its
   * key. Options carry over; hooks registered on the original do not, so call
   * `.contextKey()` before registering hooks.
   */
  contextKey: <const NewKey extends string>(
    newKey: NewKey
  ) => OrpcPermix<D, NewKey, Context, Meta>
}

function createFactory<
  D extends Definition,
  Key extends string,
  Context extends OrpcContext,
  Meta extends OrpcMeta,
>(
  key: Key,
  options: PermixOptions<D, Context, Meta>
): OrpcPermix<D, Key, Context, Meta> {
  return {
    ...buildPermix<D, Key, Context, Meta>(key, options),
    contextKey: (newKey) => createFactory(newKey, options),
  }
}

/**
 * Create a middleware factory that wires Permix into oRPC procedures.
 *
 * Use `.contextKey('name')` to get a factory with a custom context key (its
 * literal type is inferred automatically). Defaults to `'permix'`. It returns a
 * new factory, so call it before registering hooks.
 *
 * Pass your oRPC context type (and meta type) as the second (and third) type
 * argument to type `context` (and `procedure` meta) in `onForbidden`.
 *
 * @example
 * ```ts
 * import { os } from '@orpc/server'
 * import { createPermix } from 'permix/orpc'
 *
 * const permix = createPermix<{
 *   post: ['create']
 * }>()
 *
 * const orpc = os
 *   .use(({ next }) => {
 *     return next({
 *       context: permix.setupContext({
 *         post: { create: true }
 *       }),
 *     })
 *   })
 *
 * export const createPost = orpc
 *   .use(permix.checkMiddleware('post.create'))
 *   .handler(() => { ... })
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/orpc
 */
export function createPermix<
  D extends Definition,
  Context extends OrpcContext = Record<string, unknown>,
  Meta extends OrpcMeta = OrpcMeta,
>(
  options: PermixOptions<D, Context, Meta> = {}
): OrpcPermix<D, 'permix', Context, Meta> {
  return createFactory('permix', options)
}
