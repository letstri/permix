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
   * Lifecycle hook that resolves the rules. Defaults to `'onRequest'`.
   *
   * - `'onRequest'`: earliest; runs before route-level `onRequest` hooks
   *   (such as `onRequest: [app.authenticate]`), so auth must be app-level.
   * - `'preValidation'`: runs after every `onRequest` hook (app- and
   *   route-level) and has the parsed `request.body`.
   * - `'preHandler'`: latest; also has the parsed `request.body`. Runs before
   *   route-level `preHandler` hooks such as `checkMiddleware`, but in
   *   registration order with app-level ones: add a `checkMiddleware` via
   *   `addHook('preHandler', …)` only after registering this plugin.
   */
  hook?: 'onRequest' | 'preValidation' | 'preHandler'
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called when a `checkMiddleware` denies the request. Defaults to a 403 JSON
   * response of `{ error: 'Forbidden' }`.
   */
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

        // The three hooks share the `(request, reply)` signature; the cast
        // only picks one `addHook` overload for the union.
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
        // `request.getDecorator`/`setDecorator` landed in Fastify 5.3.
        fastify: '>=5.3.0',
        name: pluginName,
      }
    )
  }

  const checkMiddleware: (...args: CheckArgs<D>) => preHandlerHookHandler =
    (...args) =>
    async (request, reply) => {
      if (!adapter.getOrThrow(request).check(...args)) {
        // `reply.sent` stays `false` while async `onSend` hooks are pending, so
        // record whether `onForbidden` responded instead of trusting it.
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
            // Without `onForbidden` the fallback already sent the 403; while an
            // async `onSend` is pending `reply.sent` is still `false`, so
            // checking it would send a second response.
            handled: () => !onForbidden || responded || reply.sent,
          }
        )
        // Returning the reply makes Fastify wait for the response instead of
        // running the route handler (it would while `onSend` hooks are async).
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
 * Create a plugin factory that wires Permix into Fastify routes.
 *
 * `.contextKey('name')` returns a new factory with a custom request decorator
 * key (the default is a unique `Symbol('permix')` per factory).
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
   * Return a new, independent factory (same options) that stores the
   * request-scoped instance under `newKey`. This factory keeps its own key.
   * Hooks are not shared between the two, so call `.contextKey()` first and
   * register hooks on the factory it returns.
   */
  contextKey: (newKey: string | symbol) => FastifyPermix<D>
}
