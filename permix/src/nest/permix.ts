import type { CanActivate, ExecutionContext } from '@nestjs/common'
import { ForbiddenException, UseGuards } from '@nestjs/common'

import type { Permix as PermixCore } from '../core'
import { PermixNotFoundError } from '../core'
import { createAdapter } from '../core/adapter'
import type { CheckArgs, CheckContext } from '../core/check'
import type { Definition } from '../core/definitions'
import type { Rules } from '../core/permix'
import type { MaybePromise } from '../utils'

/**
 * HTTP request object from `ExecutionContext.switchToHttp().getRequest()`.
 * Nest supports several HTTP adapters with no request type in common, so this
 * stays `any`; annotate your own `@Req()` parameters to get a typed request.
 */
export type NestHttpRequest = any

export interface GuardContext {
  req: NestHttpRequest
  context: ExecutionContext
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called when a `@Check` decorator denies the request. Defaults to throwing
   * a Nest `ForbiddenException` with `{ error: 'Forbidden' }`. The handler is
   * expected to throw: returning normally lets Nest raise its own
   * `ForbiddenException`.
   */
  onForbidden?: (params: CheckContext<D> & GuardContext) => MaybePromise<void>
}

function getRequest(context: ExecutionContext): NestHttpRequest {
  return context.switchToHttp().getRequest()
}

/**
 * Every `@Check` on the handler, or else every `@Check` on the controller.
 * Stacked decorators are all enforced (AND).
 */
function readChecks<D extends Definition>(
  metadataKey: string | symbol,
  context: ExecutionContext
): CheckArgs<D>[] | undefined {
  return (Reflect.getMetadata(metadataKey, context.getHandler()) ??
    Reflect.getMetadata(metadataKey, context.getClass())) as
    | CheckArgs<D>[]
    | undefined
}

function buildPermix<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
) {
  const checkMetadataKey = Symbol('permix:check')
  // A controller- and a handler-level `@Check` each attach `enforce`; only the
  // first run per request evaluates them.
  const enforced = new WeakSet<object>()

  const adapter = createAdapter<D, object, string | symbol>(
    () => key,
    (req, key) => Reflect.get(req, key)
  )

  /**
   * Nest guard that sets up a per-request Permix instance. Register globally
   * with `APP_GUARD`, or per-controller / per-route with `@UseGuards`.
   *
   * Non-HTTP contexts (RPC, WebSockets, GraphQL) are left untouched.
   */
  function guard(
    callbackOrRules:
      | ((context: GuardContext) => MaybePromise<Rules<D>>)
      | Rules<D>
  ): CanActivate {
    return {
      async canActivate(context) {
        if (context.getType() !== 'http') {
          return true
        }
        const req = getRequest(context)
        req[key] = await adapter.setup(callbackOrRules, {
          req,
          context,
        })
        return true
      },
    }
  }

  const enforce: CanActivate = {
    async canActivate(context) {
      const checks = readChecks<D>(checkMetadataKey, context)
      if (!checks?.length) {
        return true
      }
      // `guard()` skips non-HTTP contexts, so there is no instance to check
      // against — fail closed rather than let the `@Check` through.
      if (context.getType() !== 'http') {
        throw new PermixNotFoundError(key)
      }
      const req = getRequest(context)
      if (enforced.has(req)) {
        return true
      }
      const permix = adapter.getOrThrow(req)
      const denied = checks.find((args) => !permix.check(...args))
      if (!denied) {
        enforced.add(req)
        return true
      }
      await adapter.forbid(
        denied,
        { req, context },
        {
          onForbidden: options.onForbidden,
          fallback: () => {
            throw new ForbiddenException({ error: 'Forbidden' })
          },
          handled: () => true,
        }
      )
      return false
    },
  }

  /**
   * Method or class decorator that enforces a permission. A handler-level
   * `@Check` overrides a controller-level one. Stacked `@Check` decorators on
   * the same handler or controller must all pass.
   *
   * Throws `PermixNotFoundError` when `guard()` has not run for the request,
   * so a forgotten setup guard is a loud failure, not an unprotected route.
   */
  const Check = (...args: CheckArgs<D>): MethodDecorator & ClassDecorator =>
    ((
      target: object,
      propertyKey?: string | symbol,
      descriptor?: TypedPropertyDescriptor<unknown>
    ) => {
      const metadataTarget = descriptor?.value ?? target
      const checks = Reflect.getMetadata(checkMetadataKey, metadataTarget) as
        | CheckArgs<D>[]
        | undefined
      Reflect.defineMetadata(
        checkMetadataKey,
        [...(checks ?? []), args],
        metadataTarget
      )
      if (!checks) {
        UseGuards(enforce)(target, propertyKey!, descriptor!)
      }
    }) as MethodDecorator & ClassDecorator

  return adapter.expose({
    guard,
    Check,
    get: <R extends object>(req: R): PermixCore<D> | null => adapter.get(req),
    getOrThrow: <R extends object>(req: R): PermixCore<D> =>
      adapter.getOrThrow(req),
    getRules: <R extends object>(req: R): Rules<D> | null =>
      adapter.getRules(req),
  })
}

/**
 * Create a guard factory that wires Permix into NestJS routes.
 *
 * `.contextKey('name')` returns a new factory with a custom request key
 * (the default is a unique `Symbol('permix')` per factory).
 *
 * @link https://permix.letstri.dev/docs/integrations/nest
 */
export function createPermix<D extends Definition>(
  options: PermixOptions<D> = {}
): NestPermix<D> {
  return createFactory<D>(Symbol('permix'), options)
}

function createFactory<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
): NestPermix<D> {
  return Object.assign(buildPermix<D>(key, options), {
    contextKey: (newKey: string | symbol) => createFactory<D>(newKey, options),
  })
}

/** Return type of {@link createPermix}. */
export type NestPermix<D extends Definition> = ReturnType<
  typeof buildPermix<D>
> & {
  /**
   * Return a new, independent factory (same options) that stores the
   * request-scoped instance under `newKey`. This factory keeps its own key.
   * Hooks are not shared between the two, so call `.contextKey()` first and
   * register hooks on the factory it returns.
   */
  contextKey: (newKey: string | symbol) => NestPermix<D>
}
