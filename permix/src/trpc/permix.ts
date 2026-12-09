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

/** Resolved value of a tRPC middleware's `next()`. */
export type TrpcMiddlewareResult = Awaited<
  ReturnType<TrpcMiddlewareOptions<object, object>['next']>
>

/** `onForbidden` params. `Context`/`Meta`: {@link createPermix} type args. */
export interface TrpcForbiddenParams<
  D extends Definition,
  Context extends object = Record<string, unknown>,
  Meta extends object = object,
> extends CheckContext<D> {
  ctx: Context
  type: TRPCProcedureType
  /** E.g. `'post.byId'`. */
  procedurePath: string
  /** Input as left by preceding validators. */
  input: unknown
  /** Input as sent by the client, before validation. */
  getRawInput: () => Promise<unknown>
  meta: Meta | undefined
  /** Aborts on client cancel or disconnect. */
  signal: AbortSignal | undefined
  batchIndex: number
  /** Runs the procedure anyway; return its result to allow the request. */
  next: TrpcMiddlewareOptions<Context, Meta>['next']
}

export interface PermixOptions<
  D extends Definition,
  Context extends object = Record<string, unknown>,
  Meta extends object = object,
> {
  /**
   * Called on denial. Throw your own error or return `next()`'s result to
   * allow; any other return (incl. `undefined`) throws `FORBIDDEN`.
   */
  onForbidden?: (
    params: TrpcForbiddenParams<D, Context, Meta>
  ) => MaybePromise<TrpcMiddlewareResult | void>
}

type TrpcContext<D extends Definition, Key extends string> = {
  [P in Key]: PermixCore<D>
}
/**
 * Permix slot plus `onForbidden`'s `Context`. The default
 * `Record<string, unknown>` adds nothing (intersecting it would reject
 * interface contexts), so the default middleware fits any procedure.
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

      // Only `next()`'s result allows; anything else falls back to FORBIDDEN.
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

/** {@link createPermix} return type; `Key` = context key (default `'permix'`). */
export type TrpcPermix<
  D extends Definition,
  Key extends string = 'permix',
  Context extends object = Record<string, unknown>,
  Meta extends object = object,
> = ReturnType<typeof buildPermix<D, Key, Context, Meta>> & {
  /**
   * New independent factory storing the instance under `newKey` (literal
   * inferred). Options carry over, hooks don't: call before registering hooks.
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
 * tRPC middleware factory. Context key defaults to `'permix'` (see
 * `.contextKey()`). 2nd/3rd type args type `ctx`/`meta` in `onForbidden`.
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
