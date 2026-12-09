import type {
  TRPCMiddlewareBuilder,
  TRPCMiddlewareFunction,
  TRPCProcedureType,
} from '@trpc/server'
import { initTRPC, TRPCError } from '@trpc/server'

import type { Permix as PermixCore } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

type TrpcMiddlewareOptions<Context, Meta> = Parameters<
  TRPCMiddlewareFunction<Context, Meta, object, object, unknown>
>[0]

/** What a tRPC middleware's `next()` resolves to. */
export type TrpcMiddlewareResult = Awaited<
  ReturnType<TrpcMiddlewareOptions<object, object>['next']>
>

/**
 * Parameters passed to `onForbidden`. `Context` and `Meta` are the second and
 * third type arguments of {@link createPermix}.
 */
export interface TrpcForbiddenParams<
  D extends Definition,
  Context extends object = Record<string, unknown>,
  Meta extends object = object,
> extends CheckContext<D> {
  /** The procedure's context. */
  ctx: Context
  /** The procedure type: `'query'`, `'mutation'` or `'subscription'`. */
  type: TRPCProcedureType
  /** The procedure's path, such as `'post.byId'`. */
  procedurePath: string
  /** The input, as the validators that ran before this middleware left it. */
  input: unknown
  /** Reads the input as the client sent it, before any validator ran. */
  getRawInput: () => Promise<unknown>
  meta: Meta | undefined
  /** Aborts when the client cancels the request or disconnects. */
  signal: AbortSignal | undefined
  /** The index of this call in a batch request. */
  batchIndex: number
  /** Runs the procedure anyway. Return its result to let the request through. */
  next: TrpcMiddlewareOptions<Context, Meta>['next']
}

export interface PermixOptions<
  D extends Definition,
  Context extends object = Record<string, unknown>,
  Meta extends object = object,
> {
  /**
   * Called when `checkMiddleware` denies a request. Throw your own error, or
   * return the result of `next()` to let the request through. Any other
   * return value (including `undefined`) throws the default `FORBIDDEN`
   * error.
   */
  onForbidden?: (
    params: TrpcForbiddenParams<D, Context, Meta>
  ) => MaybePromise<TrpcMiddlewareResult | void>
}

type TrpcContext<D extends Definition, Key extends string> = {
  [P in Key]: PermixCore<D>
}
/**
 * The context `checkMiddleware` requires: the Permix slot plus the `Context`
 * `onForbidden` is typed with. The default `Record<string, unknown>` adds
 * nothing (intersecting it would reject procedures whose context is an
 * interface), so any procedure accepts the default factory's middleware.
 */
type TrpcRequiredContext<
  D extends Definition,
  Key extends string,
  Context extends object,
> = TrpcContext<D, Key> & (string extends keyof Context ? unknown : Context)
type TrpcRootContext<
  D extends Definition,
  Key extends string,
  Context extends object,
> =
  TrpcRequiredContext<D, Key, Context> extends (...args: any[]) => infer TReturn
    ? Awaited<TReturn>
    : TrpcRequiredContext<D, Key, Context>

function buildPermix<
  D extends Definition,
  Key extends string,
  Context extends object,
  Meta extends object,
>(key: Key, options: PermixOptions<D, Context, Meta>) {
  const adapter = createAdapter<
    D,
    Record<string, PermixCore<D> | undefined>,
    Key
  >(
    () => key,
    (ctx, key) => ctx[key]
  )

  const t = initTRPC.context<TrpcRequiredContext<D, Key, Context>>().create()

  function setupContext(rules: Rules<D>): TrpcContext<D, Key> {
    return { [key]: adapter.create(rules) } as TrpcContext<D, Key>
  }

  function checkMiddleware(...args: CheckArgs<D>) {
    return t.middleware(async (opts) => {
      const ctx = opts.ctx as Record<string, PermixCore<D>>

      if (adapter.getOrThrow(ctx).check(...args)) {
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
        next: (async (...nextArgs: Parameters<typeof next>) => {
          nextResult = await next(...nextArgs)
          return nextResult
        }) as typeof next,
      } as unknown as Omit<
        TrpcForbiddenParams<D, Context, Meta>,
        'path' | 'data'
      >

      return (await adapter.forbid(args, params, {
        onForbidden: options.onForbidden,
        handled: (result) => result === nextResult,
        fallback: () => {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'You do not have permission to perform this action',
          })
        },
      })) as Awaited<ReturnType<typeof next>>
    }) as TRPCMiddlewareBuilder<
      TrpcRootContext<D, Key, Context>,
      object,
      unknown,
      unknown
    >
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
export type TrpcPermix<
  D extends Definition,
  Key extends string = 'permix',
  Context extends object = Record<string, unknown>,
  Meta extends object = object,
> = ReturnType<typeof buildPermix<D, Key, Context, Meta>> & {
  /**
   * Returns a new, independent factory that stores the instance under
   * `newKey` (its literal type is inferred). The original factory keeps its
   * key. Options carry over; hooks registered on the original do not, so call
   * `.contextKey()` before registering hooks.
   */
  contextKey: <const NewKey extends string>(
    newKey: NewKey
  ) => TrpcPermix<D, NewKey, Context, Meta>
}

function createFactory<
  D extends Definition,
  Key extends string,
  Context extends object,
  Meta extends object,
>(
  key: Key,
  options: PermixOptions<D, Context, Meta>
): TrpcPermix<D, Key, Context, Meta> {
  return {
    ...buildPermix<D, Key, Context, Meta>(key, options),
    contextKey: (newKey) => createFactory(newKey, options),
  }
}

/**
 * Create a middleware factory that wires Permix into tRPC procedures.
 *
 * Use `.contextKey('name')` to get a factory with a custom context key (its
 * literal type is inferred automatically). Defaults to `'permix'`. It returns a
 * new factory, so call it before registering hooks.
 *
 * Pass your tRPC context type (and meta type) as the second (and third) type
 * argument to type `ctx` (and `meta`) in `onForbidden`.
 *
 * @example
 * ```ts
 * import { initTRPC } from '@trpc/server'
 * import { createPermix } from 'permix/trpc'
 *
 * const permix = createPermix<{
 *   post: ['create', 'read']
 * }>()
 *
 * const t = initTRPC.context<Context>().create()
 *
 * const trpc = t.procedure
 *   .use(({ next }) => {
 *     return next({
 *       ctx: permix.setupContext({
 *         post: { create: true },
 *       }),
 *     })
 *   })
 *
 * export const router = trpc.router({
 *   createPost: trpc
 *     .use(permix.checkMiddleware('post.create'))
 *     .mutation(({ ctx }) => { ... }),
 * })
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/trpc
 */
export function createPermix<
  D extends Definition,
  Context extends object = Record<string, unknown>,
  Meta extends object = object,
>(
  options: PermixOptions<D, Context, Meta> = {}
): TrpcPermix<D, 'permix', Context, Meta> {
  return createFactory('permix', options)
}
