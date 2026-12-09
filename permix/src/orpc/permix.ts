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

/** Return value of an oRPC middleware's `next()`. */
export type OrpcMiddlewareResult = MiddlewareResult<
  Record<PropertyKey, unknown>,
  unknown
>

/** `onForbidden` params. `Context`/`Meta`: {@link createPermix} type args. */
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
  /** E.g. `['post', 'create']`. */
  procedurePath: readonly string[]
  input: unknown
  /** Runs the procedure anyway; return its result to allow the request. */
  next: MiddlewareNextFn<unknown>
}

export interface PermixOptions<
  D extends Definition,
  Context extends OrpcContext = Record<string, unknown>,
  Meta extends OrpcMeta = OrpcMeta,
> {
  /**
   * Called on denial. Throw your own error or return `next()`'s result to
   * allow; any other return (incl. `undefined`) throws `FORBIDDEN`.
   */
  onForbidden?: (
    params: OrpcForbiddenParams<D, Context, Meta>
  ) => OrpcMiddlewareResult | MaybePromise<void>
}

type OrpcPermixContext<D extends Definition, Key extends string> = {
  [P in Key]: PermixCore<D>
}

/**
 * Permix slot plus `onForbidden`'s `Context`. The default
 * `Record<string, unknown>` adds nothing (intersecting it would reject
 * interface contexts), so the default middleware fits any procedure.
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

      // Only `next()`'s result allows; anything else falls back to FORBIDDEN.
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

/** {@link createPermix} return type; `Key` = context key (default `'permix'`). */
export type OrpcPermix<
  D extends Definition,
  Key extends string = 'permix',
  Context extends OrpcContext = Record<string, unknown>,
  Meta extends OrpcMeta = OrpcMeta,
> = ReturnType<typeof buildPermix<D, Key, Context, Meta>> & {
  /**
   * New independent factory storing the instance under `newKey` (literal
   * inferred). Options carry over, hooks don't: call before registering hooks.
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
 * oRPC middleware factory. Context key defaults to `'permix'` (see
 * `.contextKey()`). 2nd/3rd type args type `context`/`procedure` meta in
 * `onForbidden`.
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
