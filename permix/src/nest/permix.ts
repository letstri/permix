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
 * `switchToHttp().getRequest()` result. `any`: Nest's HTTP adapters share no
 * request type; annotate `@Req()` params yourself.
 */
export type NestHttpRequest = any

export interface GuardContext {
  req: NestHttpRequest
  context: ExecutionContext
}

export interface PermixOptions<D extends Definition> {
  /**
   * Called when `@Check` denies. Default: throws `ForbiddenException`
   * `{ error: 'Forbidden' }`. Should throw; returning lets Nest throw its own
   * `ForbiddenException`.
   */
  onForbidden?: (params: CheckContext<D> & GuardContext) => MaybePromise<void>
}

function getRequest(context: ExecutionContext): NestHttpRequest {
  return context.switchToHttp().getRequest()
}

function readChecks<D extends Definition>(
  metadataKey: string | symbol,
  target: object
): CheckArgs<D>[] | undefined {
  return Reflect.getMetadata(metadataKey, target) as CheckArgs<D>[] | undefined
}

function buildPermix<D extends Definition>(
  key: string | symbol,
  options: PermixOptions<D>
) {
  const checkMetadataKey = Symbol('permix:check')

  const adapter = createAdapter<D, object, string | symbol>(
    () => key,
    (req, key) => Reflect.get(req, key)
  )

  /**
   * Guard creating a per-request instance. Register via `APP_GUARD` or
   * `@UseGuards`. Skips non-HTTP contexts (RPC, WebSockets, GraphQL).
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

  async function enforce(
    context: ExecutionContext,
    checks: CheckArgs<D>[] | undefined
  ): Promise<boolean> {
    if (!checks?.length) {
      return true
    }
    // `guard()` skips non-HTTP contexts: no instance, so fail closed.
    if (context.getType() !== 'http') {
      throw new PermixNotFoundError(key)
    }
    const req = getRequest(context)
    const permix = adapter.getOrThrow(req)
    const denied = checks.find((args) => !permix.check(...args))
    if (!denied) {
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
  }

  // Controller `@Check` → `enforceClass`, handler `@Check` → `enforceHandler`.
  // Nest runs controller guards first, so `enforceClass` defers to a handler
  // `@Check`: it runs once, after any route-level `guard()` set the rules.
  const enforceClass: CanActivate = {
    canActivate: (context) =>
      readChecks<D>(checkMetadataKey, context.getHandler())?.length
        ? true
        : enforce(context, readChecks<D>(checkMetadataKey, context.getClass())),
  }

  const enforceHandler: CanActivate = {
    canActivate: (context) =>
      enforce(context, readChecks<D>(checkMetadataKey, context.getHandler())),
  }

  /**
   * Method/class decorator enforcing a permission. Handler `@Check` overrides
   * controller's; subclass's overrides base's. Stacked `@Check`s must all
   * pass. Throws `PermixNotFoundError` if `guard()` didn't run.
   */
  const Check = (...args: CheckArgs<D>): MethodDecorator & ClassDecorator =>
    ((
      target: object,
      propertyKey?: string | symbol,
      descriptor?: TypedPropertyDescriptor<unknown>
    ) => {
      const metadataTarget = descriptor?.value ?? target
      // Own metadata only, so a subclass `@Check` replaces the base's.
      // Enforcement reads inherited metadata: no own `@Check` keeps the base's.
      const ownChecks = Reflect.getOwnMetadata(
        checkMetadataKey,
        metadataTarget
      ) as CheckArgs<D>[] | undefined
      const inheritedChecks = readChecks<D>(checkMetadataKey, metadataTarget)
      Reflect.defineMetadata(
        checkMetadataKey,
        [...(ownChecks ?? []), args],
        metadataTarget
      )
      // `@UseGuards` is inherited too: attach only if no base did.
      if (!inheritedChecks) {
        UseGuards(descriptor ? enforceHandler : enforceClass)(
          target,
          propertyKey!,
          descriptor!
        )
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
 * NestJS guard factory. Request key defaults to a unique `Symbol('permix')`
 * per factory (see `.contextKey()`).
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

/** {@link createPermix} return type. */
export type NestPermix<D extends Definition> = ReturnType<
  typeof buildPermix<D>
> & {
  /**
   * New independent factory (same options) storing the instance under
   * `newKey`. Hooks aren't shared: register them on the returned factory.
   */
  contextKey: (newKey: string | symbol) => NestPermix<D>
}
