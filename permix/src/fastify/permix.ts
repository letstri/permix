import type {
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
  preHandlerHookHandler,
} from 'fastify'
import fp from 'fastify-plugin'

import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Permix as PermixCore, Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

let pluginCounter = 0

export interface MiddlewareContext {
  request: FastifyRequest
  reply: FastifyReply
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called when a `checkHandler` denies the request. Defaults to a 403 JSON
   * response of `{ error: 'Forbidden' }`.
   */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<void>
}

function buildPermix<D extends Definition>(
  resolveKey: () => string | symbol,
  options: PermixOptions<D> = {}
) {
  const pluginName = `permix-${pluginCounter++}`

  const adapter = createAdapter<D, FastifyRequest, string | symbol>(
    resolveKey,
    (request, key) => {
      try {
        return request.getDecorator<PermixCore<D> | undefined>(key)
      } catch {
        return null
      }
    }
  )

  function setupMiddleware(
    callbackOrRules:
      | ((context: MiddlewareContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): FastifyPluginAsync {
    return fp(
      async (fastify) => {
        fastify.decorateRequest(resolveKey(), null)

        fastify.addHook('onRequest', async (request, reply) => {
          request.setDecorator(
            resolveKey(),
            await adapter.setup(callbackOrRules, { request, reply })
          )
        })
      },
      {
        fastify: '5.x',
        name: pluginName,
      }
    )
  }

  const checkMiddleware: (...args: CheckArgs<D>) => preHandlerHookHandler =
    (...args) =>
    async (request, reply) => {
      if (!adapter.getOrThrow(request).check(...args)) {
        await adapter.forbid(
          args,
          { request, reply },
          {
            onForbidden: options.onForbidden,
            fallback: ({ reply }) => {
              reply.status(403).send({ error: 'Forbidden' })
            },
            handled: () => reply.sent,
          }
        )
      }
    }

  return adapter.expose({
    setupMiddleware,
    checkMiddleware,
    get: adapter.get,
    getOrThrow: adapter.getOrThrow,
    getRules: adapter.getRules,
  })
}

/**
 * Create a plugin factory that wires Permix into Fastify routes.
 *
 * Use `.contextKey('name')` to set a custom request decorator key (defaults to
 * a unique `Symbol('permix')`).
 *
 * @example
 * ```ts
 * import Fastify from 'fastify'
 * import { createPermix } from 'permix/fastify'
 *
 * const permix = createPermix<{
 *   post: ['create', 'read']
 * }>()
 *
 * const app = Fastify()
 * await app.register(permix.setupMiddleware(({ request }) => ({
 *   post: { create: !!request.user, read: true },
 * })))
 *
 * app.get('/posts', {
 *   preHandler: permix.checkMiddleware('post.read'),
 * }, (request, reply) => reply.send({ ok: true }))
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/fastify
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
) {
  let key: string | symbol = Symbol('permix')
  const permix = buildPermix<D>(() => key, options)

  return Object.assign(permix, {
    contextKey(newKey: string | symbol) {
      key = newKey
      return permix
    },
  })
}

export type FastifyPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
