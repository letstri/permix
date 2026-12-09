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
  /** Resolver result; rejects if `server/permix.ts` throws. */
  context: () => Promise<unknown>
  /** Resolver result, or `undefined` if it throws (logged once per request). */
  tryContext: () => Promise<{ context: unknown } | undefined>
  /**
   * Request-scoped instance. If resolver or rules throw: never set up, every
   * check `false`. Rejects for unknown name.
   */
  get: (name: string) => Promise<Permix<Definition>>
}

/**
 * Request context resolver; default export of `server/permix.ts`. Must return
 * JSON-serializable data: the browser re-runs `shared/permix` rules with it.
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
      // `.then` caches a sync throw as rejection: resolver runs once per request.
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
        instance = state.tryContext().then((resolved) => {
          if (!resolved) {
            return createDenyingPermix()
          }
          const permix = createPermix<Definition>()
          try {
            permix.setup(definition.rules(resolved.context))
          } catch (error) {
            console.error(
              `[permix] Running the "${name}" rules with the request context failed, denying every check.`,
              error
            )
            return createDenyingPermix()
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

/**
 * Fail closed (resolver or rules threw): never set up, and `check` returns
 * `false` instead of throwing `PermixNotReadyError` so handlers reach their own
 * 403. No context means no rules shape for `false` leaves, and a callback like
 * `c => !c('post.create')` would allow, so `check` denies outright.
 */
function createDenyingPermix(): Permix<Definition> {
  return { ...createPermix<Definition>(), check: () => false }
}

function requestState(event: PermixEvent): PermixRequestState {
  const context = event.context
  return (context.$permix ??= createPermixRequestState(event))
}

/**
 * Request context from `server/permix.ts`. Rejects with the resolver's error
 * (unlike `getPermix`/`requirePermission`, which deny).
 */
export function getPermixContext(event: PermixEvent): Promise<PermixContext> {
  return requestState(event).context()
}

/**
 * Request-scoped instance of a `shared/permix` definition. If
 * `server/permix.ts` or rules throw: never set up, every `check()` returns
 * `false` (error logged once).
 */
export function getPermix<N extends PermixInstanceName = 'default'>(
  event: PermixEvent,
  name?: N
): Promise<Permix<PermixDefinitionOf<N>>> {
  // Via `unknown`: relating two `Permix<…>` types expands `check` arg unions.
  return requestState(event).get(name ?? 'default') as unknown as Promise<
    Permix<PermixDefinitionOf<N>>
  >
}

/** Throws 403 unless the default instance allows; also 403 if context or rules throw. */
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
