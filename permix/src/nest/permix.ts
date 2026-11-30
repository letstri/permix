import type { CanActivate, ExecutionContext } from '@nestjs/common'
import {
  applyDecorators,
  ForbiddenException,
  SetMetadata,
  UseGuards,
} from '@nestjs/common'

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

function readCheckArgs<D extends Definition>(
  metadataKey: string | symbol,
  context: ExecutionContext
): CheckArgs<D> | undefined {
  const handler = context.getHandler()
  const classRef = context.getClass()
  const fromHandler = Reflect.getMetadata(metadataKey, handler) as
    | CheckArgs<D>
    | undefined
  if (fromHandler) {
    return fromHandler
  }
  return Reflect.getMetadata(metadataKey, classRef) as CheckArgs<D> | undefined
}

function buildPermix<D extends Definition>(
  resolveKey: () => string | symbol,
  options: PermixOptions<D> = {}
) {
  const checkMetadataKey = Symbol('permix:check')

  const adapter = createAdapter<D, object, string | symbol>(
    resolveKey,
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
        req[resolveKey()] = await adapter.setup(callbackOrRules, {
          req,
          context,
        })
        return true
      },
    }
  }

  const enforce: CanActivate = {
    async canActivate(context) {
      const args = readCheckArgs<D>(checkMetadataKey, context)
      if (!args) {
        return true
      }
      // `guard()` skips non-HTTP contexts, so there is no instance to check
      // against — fail closed rather than let the `@Check` through.
      if (context.getType() !== 'http') {
        throw new PermixNotFoundError(resolveKey())
      }
      const req = getRequest(context)
      if (adapter.getOrThrow(req).check(...args)) {
        return true
      }
      await adapter.forbid(
        args,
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
   * `@Check` overrides a controller-level one.
   *
   * Throws `PermixNotFoundError` when `guard()` has not run for the request,
   * so a forgotten setup guard is a loud failure, not an unprotected route.
   */
  const Check: (...args: CheckArgs<D>) => MethodDecorator & ClassDecorator = (
    ...args
  ) => applyDecorators(SetMetadata(checkMetadataKey, args), UseGuards(enforce))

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
 * Use `.contextKey('name')` to set a custom request key (defaults to a unique
 * `Symbol('permix')`).
 *
 * @link https://permix.letstri.dev/docs/integrations/nest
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

/** Return type of {@link createPermix}. */
export type NestPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
