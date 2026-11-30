import { ORPCError, os } from '@orpc/server'

import type { Permix as PermixCore } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'

export interface PermixOptions<D extends Definition> {
  onForbidden?: (
    params: CheckContext<D> & {
      context: Record<string, any>
      next: (...args: any[]) => any
    }
  ) => any
}

function buildPermix<D extends Definition, const Key extends string>(
  resolveKey: () => string,
  options: PermixOptions<D> = {}
) {
  const adapter = createAdapter<
    D,
    Record<string, PermixCore<D> | undefined>,
    string
  >(resolveKey, (context, key) => context[key])

  const plugin = os.$context<{ [P in Key]: PermixCore<D> }>()

  function setupContext(rules: Rules<D>): { [P in Key]: PermixCore<D> } {
    return { [resolveKey()]: adapter.create(rules) } as {
      [P in Key]: PermixCore<D>
    }
  }

  function checkMiddleware(...args: CheckArgs<D>) {
    return plugin.middleware(async (opts) => {
      const context = opts.context as Record<string, PermixCore<D>>

      if (adapter.getOrThrow(context).check(...args)) {
        return await opts.next()
      }

      return await adapter.forbid(args, opts, {
        onForbidden: options.onForbidden,
        fallback: () => {
          throw new ORPCError('FORBIDDEN', {
            message: 'You do not have permission to perform this action',
          })
        },
      })
    })
  }

  return adapter.expose({
    setupContext,
    checkMiddleware,
    getRules: adapter.getRules,
  })
}

/**
 * Create a middleware factory that wires Permix into oRPC procedures.
 *
 * Use `.contextKey('name')` to set a custom context key (its literal type is
 * inferred automatically). Defaults to `'permix'`.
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

export type OrpcPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
