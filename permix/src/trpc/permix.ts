import type { TRPCMiddlewareBuilder } from '@trpc/server'
import { initTRPC, TRPCError } from '@trpc/server'

import type { Permix as PermixCore } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'

export interface PermixOptions<D extends Definition> {
  onForbidden?: (
    params: CheckContext<D> & {
      ctx: Record<string, any>
      next: (...args: any[]) => any
    }
  ) => any
}

type TrpcContext<D extends Definition, Key extends string> = {
  [P in Key]: PermixCore<D>
}
type TrpcRootContext<D extends Definition, Key extends string> =
  TrpcContext<D, Key> extends (...args: any[]) => infer TReturn
    ? Awaited<TReturn>
    : TrpcContext<D, Key>

function buildPermix<D extends Definition, const Key extends string>(
  resolveKey: () => string,
  options: PermixOptions<D> = {}
) {
  const adapter = createAdapter<
    D,
    Record<string, PermixCore<D> | undefined>,
    Key
  >(
    () => resolveKey() as Key,
    (ctx, key) => ctx[key]
  )

  const t = initTRPC.context<{ [P in Key]: PermixCore<D> }>().create()

  function setupContext(rules: Rules<D>): { [P in Key]: PermixCore<D> } {
    return { [resolveKey() as Key]: adapter.create(rules) } as {
      [P in Key]: PermixCore<D>
    }
  }

  function checkMiddleware(...args: CheckArgs<D>) {
    return t.middleware(async (opts) => {
      const ctx = opts.ctx as Record<string, PermixCore<D>>

      if (adapter.getOrThrow(ctx).check(...args)) {
        return await opts.next()
      }

      return await adapter.forbid(args, opts, {
        onForbidden: options.onForbidden,
        fallback: () => {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'You do not have permission to perform this action',
          })
        },
      })
    }) as TRPCMiddlewareBuilder<
      TrpcRootContext<D, Key>,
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
 * Create a middleware factory that wires Permix into tRPC procedures.
 *
 * Use `.contextKey('name')` to set a custom context key (its literal type is
 * inferred automatically). Defaults to `'permix'`.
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
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
) {
  let key: string = 'permix'
  const permix = buildPermix<D, 'permix'>(() => key, options)

  return Object.assign(permix, {
    contextKey<const Key extends string>(newKey: Key) {
      key = newKey
      return permix as unknown as ReturnType<typeof buildPermix<D, Key>>
    },
  })
}

export type TrpcPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
