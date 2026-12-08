import { instances as definitions } from '#permix/instances'
import resolveContext from '#permix/server'

import type { CheckArgs, Definition, Permix } from '../../../core'
import { createPermix } from '../../../core'
import type {
  PermixContext,
  PermixDefinitionOf,
  PermixEvent,
  PermixInstanceName,
} from '../../define'
import { createHttpError } from './h3'

export interface PermixRequestState {
  /** The resolver's result. Rejects when `server/permix.ts` throws. */
  context: () => Promise<unknown>
  /**
   * The resolver's result, or `undefined` when it throws. Logs the error once
   * per request.
   */
  tryContext: () => Promise<{ context: unknown } | undefined>
  /**
   * A request-scoped instance. Never set up (every check denies) when the
   * resolver or the rules throw. Rejects for an unknown instance name.
   */
  get: (name: string) => Promise<Permix<Definition>>
}

/**
 * Declare how to build the permission context of a request. Default export of
 * `server/permix.ts`. Must return JSON-serializable data: it is sent to the
 * browser, which re-runs the `shared/permix` rules with it.
 *
 * @example
 * ```ts
 * // server/permix.ts
 * export default definePermixContext(async (event) => {
 *   const { user } = await getUserSession(event)
 *   return { userId: user?.id ?? null, role: user?.role ?? 'guest' }
 * })
 * ```
 */
export function definePermixContext(
  resolve: (event: PermixEvent) => PermixContext | Promise<PermixContext>
) {
  return resolve
}

export function createPermixRequestState(
  event: PermixEvent
): PermixRequestState {
  let context: Promise<unknown> | undefined
  let settled: Promise<{ context: unknown } | undefined> | undefined
  const cache = new Map<string, Promise<Permix<Definition>>>()

  const state: PermixRequestState = {
    context() {
      // `.then` also caches a synchronous throw as a rejection, so the
      // resolver runs at most once per request.
      context ??= Promise.resolve().then(() => resolveContext?.(event))
      return context
    },
    tryContext() {
      settled ??= state
        .context()
        .then((value) => ({ context: value }))
        .catch((error: unknown) => {
          console.error(
            '[permix] Resolving the request context (server/permix.ts) failed, denying every check.',
            error
          )
          return undefined
        })
      return settled
    },
    get(name) {
      let instance = cache.get(name)
      if (!instance) {
        const definition = definitions[name]
        if (!definition) {
          const available = Object.keys(definitions).join(', ') || 'none'
          return Promise.reject(
            new Error(
              name === 'default'
                ? `[permix] No default instance. Create \`shared/permix.ts\` or pass an instance name (${available}).`
                : `[permix] Unknown instance "${name}". Available: ${available}.`
            )
          )
        }
        // Fail closed: an instance that is not set up denies every check, so
        // `requirePermission` answers 403 instead of 500.
        instance = state.tryContext().then((resolved) => {
          const permix = createPermix<Definition>()
          if (!resolved) {
            return permix
          }
          try {
            permix.setup(definition.rules(resolved.context))
          } catch (error) {
            console.error(
              `[permix] Running the "${name}" rules with the request context failed, denying every check.`,
              error
            )
          }
          return permix
        })
        cache.set(name, instance)
      }
      return instance
    },
  }

  return state
}

function requestState(event: PermixEvent): PermixRequestState {
  const context = event.context
  return (context.$permix ??= createPermixRequestState(event))
}

/**
 * The request's permission context, as returned by `server/permix.ts`.
 * Rejects with the resolver's error when it throws (unlike `getPermix` and
 * `requirePermission`, which deny): there is no context to return.
 */
export function getPermixContext(event: PermixEvent): Promise<PermixContext> {
  return requestState(event).context()
}

/**
 * The request-scoped instance of a `shared/permix` definition. When
 * `server/permix.ts` or the rules throw, the instance is never set up and
 * every check denies (the error is logged once).
 */
export function getPermix<N extends PermixInstanceName = 'default'>(
  event: PermixEvent,
  name?: N
): Promise<Permix<PermixDefinitionOf<N>>> {
  // Through `unknown`: relating two `Permix<…>` types makes TypeScript expand
  // their `check` argument unions.
  return requestState(event).get(name ?? 'default') as unknown as Promise<
    Permix<PermixDefinitionOf<N>>
  >
}

/**
 * Throw a 403 error unless the default instance allows the check. Also 403
 * when `server/permix.ts` or the rules throw (fail closed).
 *
 * @example
 * ```ts
 * export default defineEventHandler(async (event) => {
 *   await requirePermission(event, 'post.create')
 * })
 * ```
 */
export async function requirePermission(
  event: PermixEvent,
  ...args: CheckArgs<PermixDefinitionOf<'default'>>
): Promise<void> {
  const permix = await getPermix(event)
  if (
    !permix.isReady() ||
    !(permix.check as (...args: unknown[]) => boolean)(...args)
  ) {
    throw createHttpError(403, 'Forbidden')
  }
}
