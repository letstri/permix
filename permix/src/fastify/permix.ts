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

export interface SetupOptions {
  /**
   * Hook that resolves the rules. Default `'onRequest'`.
   * - `'onRequest'`: before route-level `onRequest` hooks (e.g.
   *   `[app.authenticate]`), so auth must be app-level.
   * - `'preValidation'`: after all `onRequest` hooks; has parsed `request.body`.
   * - `'preHandler'`: has parsed `request.body`; before route-level
   *   `preHandler`s, but in registration order with app-level ones, so
   *   `addHook('preHandler', checkMiddleware…)` only after this plugin.
   */
  hook?: 'onRequest' | 'preValidation' | 'preHandler'
}

export interface PermixOptions<D extends Definition> {
  /** Called on denial. Default: 403 `{ error: 'Forbidden' }`. */
  onForbidden?: (
    params: CheckContext<D> & MiddlewareContext
  ) => MaybePromise<void>
}

function buildPermix<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
) {
  const pluginName = `permix-${pluginCounter++}`

  const adapter = createAdapter<D, FastifyRequest, string | symbol>(
    () => key,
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
      | Rules<D>,
    { hook = 'onRequest' }: SetupOptions = {}
  ): FastifyPluginAsync {
    return fp(
      async (fastify) => {
        fastify.decorateRequest(key, null)

        // Same signature for all three hooks; cast just picks an overload.
        fastify.addHook(
          hook as 'onRequest',
          async (request: FastifyRequest, reply: FastifyReply) => {
            request.setDecorator(
              key,
              await adapter.setup(callbackOrRules, { request, reply })
            )
          }
        )
      },
      {
        // `request.getDecorator`/`setDecorator` need Fastify 5.3.
        fastify: '>=5.3.0',
        name: pluginName,
      }
    )
  }

  const checkMiddleware: (...args: CheckArgs<D>) => preHandlerHookHandler =
    (...args) =>
    async (request, reply) => {
      if (!adapter.getOrThrow(request).check(...args)) {
        // `reply.sent` stays `false` while async `onSend` hooks are pending,
        // so track whether `onForbidden` responded.
        let responded = false
        const { onForbidden } = options
        await adapter.forbid(
          args,
          { request, reply },
          {
            onForbidden:
              onForbidden &&
              (async (params) => {
                const originalSend = reply.send
                const originalHijack = reply.hijack
                reply.send = function send(this: FastifyReply, ...rest) {
                  responded = true
                  return originalSend.apply(this, rest)
                }
                reply.hijack = function hijack(this: FastifyReply) {
                  responded = true
                  return originalHijack.call(this)
                }
                try {
                  await onForbidden(params)
                } finally {
                  reply.send = originalSend
                  reply.hijack = originalHijack
                }
              }),
            fallback: ({ reply }) => {
              reply.status(403).send({ error: 'Forbidden' })
            },
            // No `onForbidden`: the fallback already sent 403; checking
            // `reply.sent` (false during async `onSend`) would send twice.
            handled: () => !onForbidden || responded || reply.sent,
          }
        )
        // Returning the reply stops Fastify running the handler while async
        // `onSend` hooks are pending.
        return reply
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
 * Fastify plugin factory. Request decorator key defaults to a unique
 * `Symbol('permix')` per factory (see `.contextKey()`).
 *
 * @link https://permix.letstri.dev/docs/integrations/fastify
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
): FastifyPermix<D> {
  return createFactory<D>(Symbol('permix'), options)
}

function createFactory<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
): FastifyPermix<D> {
  return Object.assign(buildPermix<D>(key, options), {
    contextKey: (newKey: string | symbol) => createFactory<D>(newKey, options),
  })
}

export type FastifyPermix<D extends Definition> = ReturnType<
  typeof buildPermix<D>
> & {
  /**
   * New independent factory (same options) storing the instance under
   * `newKey`. Hooks aren't shared: register them on the returned factory.
   */
  contextKey: (newKey: string | symbol) => FastifyPermix<D>
}
