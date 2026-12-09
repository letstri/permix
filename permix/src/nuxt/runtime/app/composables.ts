import type { ComputedRef } from 'vue'

import {
  computed,
  createError,
  navigateTo,
  showError,
  useNuxtApp,
} from '#imports'

import type { Definition, Permix } from '../../../core'
import type { PermixDefinitionOf, PermixInstanceName } from '../../define'
import { isPageAllowed, normalizePageRule } from './guard'
import type { PermixAppState } from './state'
import { getInstance, usePermixAppState } from './state'

export interface UsePermixReturn<N extends PermixInstanceName> {
  /**
   * Reactive check. Returns `false` until the permission context is loaded
   * (`isReady` is `false`), never throws.
   */
  check: Permix<PermixDefinitionOf<N>>['check']
  /**
   * Whether loading the permission context finished, successfully or not.
   * Check `error` to tell them apart.
   */
  isReady: ComputedRef<boolean>
  /**
   * Why loading the permission context failed (the server's
   * `server/permix.ts` threw, the endpoint was unreachable, or the rules
   * threw), `null` otherwise. Every check denies while it is set. Cleared by
   * a successful `refreshPermix()`. Stays `null` until `isReady`.
   */
  error: ComputedRef<Error | null>
  /** The core instance for this Nuxt app (per request during SSR). */
  permix: Permix<PermixDefinitionOf<N>>
}

/**
 * A check that re-renders on load and refresh, and denies until the context
 * is visible.
 */
export function checkReactive(
  state: PermixAppState,
  permix: Permix<Definition>,
  args: unknown[]
): boolean {
  // Reading `version` re-renders templates on load and on refresh.
  if (state.version.value === 0 || !state.visible.value || !permix.isReady()) {
    return false
  }
  // A failed load leaves every leaf `false`, but a negated callback
  // (`c => !c('post.create')`) would still pass: deny before evaluating.
  if (state.error.value) {
    return false
  }
  try {
    return (permix.check as (...args: unknown[]) => boolean)(...args)
  } catch (error) {
    // Keep the "never throws" contract: an unknown path (e.g. a typo in a
    // `<PermixCheck path>`) or a throwing rule denies instead of breaking the
    // render.
    console.warn('[permix] Check failed, denying.', error)
    return false
  }
}

/**
 * Check permissions of a `shared/permix` instance in components.
 *
 * @example
 * ```ts
 * const { check } = usePermix()
 * const flags = usePermix('flags')
 * ```
 */
export function usePermix<N extends PermixInstanceName = 'default'>(
  name?: N
): UsePermixReturn<N> {
  const state = usePermixAppState()
  const permix = getInstance(state, name ?? 'default')

  const isReady = computed(() => state.visible.value)
  // Gated like `isReady`, so the first client render matches the server's.
  const error = computed(() => (state.visible.value ? state.error.value : null))

  const check = ((...args: unknown[]) =>
    checkReactive(state, permix, args)) as unknown as Permix<
    PermixDefinitionOf<N>
  >['check']

  // Through `unknown`: relating two `Permix<…>` types makes TypeScript expand
  // their `check` argument unions.
  return {
    check,
    isReady,
    error,
    permix: permix as unknown as Permix<PermixDefinitionOf<N>>,
  }
}

/**
 * Re-fetch the permission context, e.g. after login or logout, then re-check
 * the current page's `definePageMeta({ permix })` rule. When loading fails,
 * every check denies, the page is still re-checked, and the error is rethrown.
 *
 * Does nothing during SSR: the server context belongs to the request.
 */
export async function refreshPermix(): Promise<void> {
  if (import.meta.server) {
    return
  }

  const nuxtApp = useNuxtApp()
  const state = usePermixAppState()

  let failure: { error: unknown } | undefined
  try {
    await state.refresh()
  } catch (error) {
    failure = { error }
  }

  // Another refresh may have started meanwhile: check its context.
  await state.settled()

  const value = nuxtApp.$router?.currentRoute.value.meta?.permix
  if (value) {
    const rule = normalizePageRule(value)
    if (!isPageAllowed(state, rule)) {
      await nuxtApp.runWithContext(() =>
        rule.redirect
          ? navigateTo(rule.redirect)
          : showError(
              createError({ statusCode: 403, statusMessage: 'Forbidden' })
            )
      )
    }
  }

  if (failure) {
    throw failure.error
  }
}
