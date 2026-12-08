import { cache } from 'react'

import type { Permix as PermixCore } from '../core'
import { createTemplate } from '../core'
import { createInstanceFactory } from '../core/adapter'
import type { Definition } from '../core/definitions'
import type { Rules, RulesPaths } from '../core/permix'
import type { DehydratedState } from '../core/rules'
import type { MaybePromise } from '../utils'

/**
 * Create a per-request Permix instance for Next.js App Router.
 *
 * Backed by React's `cache()`, so all server components within the same
 * render share one instance while concurrent requests stay fully isolated.
 * Set it up with `load()` in every layout, page, route handler and server
 * action that checks.
 *
 * @example
 * ```ts
 * // lib/permix.ts
 * import { createPermix } from 'permix/next'
 *
 * export const permix = createPermix<{
 *   post: ['create', 'read', 'update', 'delete']
 * }>()
 * ```
 *
 * ```ts
 * // lib/permix.server.ts
 * import { getSession } from '@/lib/auth'
 * import { permix } from '@/lib/permix'
 *
 * export const loadPermix = () =>
 *   permix.load(async () => {
 *     const session = await getSession()
 *     return {
 *       post: {
 *         create: !!session,
 *         read: true,
 *         update: session?.role === 'admin',
 *         delete: session?.role === 'admin',
 *       },
 *     }
 *   })
 * ```
 *
 * ```tsx
 * // app/layout.tsx (server component); pages await `loadPermix()` too
 * export default async function RootLayout({ children }) {
 *   const permix = await loadPermix()
 *
 *   return <Providers state={permix.dehydrate()}>{children}</Providers>
 * }
 * ```
 *
 * @link https://permix.letstri.dev/docs/integrations/next
 */
export function createPermix<D extends Definition>() {
  const { create, hook, hookOnce } = createInstanceFactory<D>()

  // Per-request isolation: concurrent requests each get their own instance;
  // multiple callers within one request share the same one. Outside a render
  // (route handlers, server actions) `cache()` does not memoize, so each call
  // gets a fresh state; `load()` returns the instance it set up for that case.
  const getState = cache(
    (): { permix: PermixCore<D>; loaded?: Promise<PermixCore<D>> } => ({
      permix: create(),
    })
  )

  function getPermix(): PermixCore<D> {
    return getState().permix
  }

  function setup(rules: Rules<D>): void {
    getPermix().setup(rules)
  }

  /**
   * Set up the request's instance from `rules` (or a callback that resolves
   * them) and return it. Within one request the callback runs once: later
   * calls, from any layout, page or `generateMetadata`, wait for the same
   * setup, so render order no longer matters.
   *
   * In route handlers and server actions, React's `cache()` is not scoped to
   * the request, so every call runs the callback; use the returned instance
   * there instead of `permix.check()`.
   *
   * @example
   * ```ts
   * // lib/permix.server.ts
   * export const loadPermix = () =>
   *   permix.load(async () => rulesFor(await getSession()))
   *
   * // app/posts/[id]/page.tsx
   * const permix = await loadPermix()
   * if (!permix.check('post.read', post)) notFound()
   * ```
   */
  function load(
    callbackOrRules: (() => MaybePromise<Rules<D>>) | Rules<D>
  ): Promise<PermixCore<D>> {
    const state = getState()

    // Store the promise before any user code (the callback, `setup` hooks)
    // runs, so a re-entrant `load()` waits for it instead of starting again.
    state.loaded ??= Promise.resolve().then(async () => {
      state.permix.setup(
        typeof callbackOrRules === 'function'
          ? await callbackOrRules()
          : callbackOrRules
      )

      return state.permix
    })

    return state.loaded
  }

  const check: PermixCore<D>['check'] = (...args) => getPermix().check(...args)

  function dehydrate(): DehydratedState<D> {
    return getPermix().dehydrate()
  }

  function get(): PermixCore<D> {
    return getPermix()
  }

  function getRules(): Rules<D> | null {
    return getPermix().getRules()
  }

  function template<T = void>(rules: Rules<D> | ((param: T) => Rules<D>)) {
    return createTemplate<D, T>(rules)
  }

  return {
    setup,
    load,
    check,
    dehydrate,
    get,
    getRules,
    template,
    hook,
    hookOnce,
    $inferDefinition: undefined as unknown as D,
    $inferPath: undefined as unknown as RulesPaths<D>,
  }
}

export type NextPermix<D extends Definition> = ReturnType<
  typeof createPermix<D>
>
