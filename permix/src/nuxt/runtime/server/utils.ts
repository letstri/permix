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
  context: () => Promise<unknown>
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
  const cache = new Map<string, Promise<Permix<Definition>>>()

  const state: PermixRequestState = {
    context() {
      context ??= Promise.resolve(resolveContext?.(event))
      return context
    },
    get(name) {
      let instance = cache.get(name)
      if (!instance) {
        const definition = definitions[name]
        if (!definition) {
          const available = Object.keys(definitions).join(', ') || 'none'
          throw new Error(
            name === 'default'
              ? `[permix] No default instance. Create \`shared/permix.ts\` or pass an instance name (${available}).`
              : `[permix] Unknown instance "${name}". Available: ${available}.`
          )
        }
        instance = state.context().then((ctx) => {
          const permix = createPermix<Definition>()
          try {
            permix.setup(definition.rules(ctx))
          } catch (error) {
            // Fail closed: an instance that is not set up denies
            // `requirePermission` with a 403 instead of a 500.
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

/** The request's permission context, as returned by `server/permix.ts`. */
export function getPermixContext(event: PermixEvent): Promise<PermixContext> {
  return requestState(event).context()
}

/** The request-scoped instance of a `shared/permix` definition. */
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
 * Throw a 403 error unless the default instance allows the check.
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
