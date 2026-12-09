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
  /** Reactive check; `false` until `isReady`, never throws. */
  check: Permix<PermixDefinitionOf<N>>['check']
  /** Context load finished (success or failure; see `error`). */
  isReady: ComputedRef<boolean>
  /**
   * Load failure (`server/permix.ts` threw, endpoint unreachable, or rules
   * threw), else `null`. All checks deny while set. Cleared by a successful
   * `refreshPermix()`. `null` until `isReady`.
   */
  error: ComputedRef<Error | null>
  /** Core instance for this Nuxt app (per request during SSR). */
  permix: Permix<PermixDefinitionOf<N>>
}

/** Re-renders on load/refresh; denies until the context is visible. */
export function checkReactive(
  state: PermixAppState,
  permix: Permix<Definition>,
  args: unknown[]
): boolean {
  // Reading `version` re-renders on load/refresh.
  if (state.version.value === 0 || !state.visible.value || !permix.isReady()) {
    return false
  }
  // Failed load: leaves are `false` but `c => !c('post.create')` would pass, so deny.
  if (state.error.value) {
    return false
  }
  try {
    return (permix.check as (...args: unknown[]) => boolean)(...args)
  } catch (error) {
    // Never throw: unknown path (e.g. `<PermixCheck path>` typo) or throwing rule denies.
    console.warn('[permix] Check failed, denying.', error)
    return false
  }
}

/** Check permissions of a `shared/permix` instance in components. */
export function usePermix<N extends PermixInstanceName = 'default'>(
  name?: N
): UsePermixReturn<N> {
  const state = usePermixAppState()
  const permix = getInstance(state, name ?? 'default')

  const isReady = computed(() => state.visible.value)
  // Gated like `isReady` so first client render matches SSR.
  const error = computed(() => (state.visible.value ? state.error.value : null))

  const check = ((...args: unknown[]) =>
    checkReactive(state, permix, args)) as unknown as Permix<
    PermixDefinitionOf<N>
  >['check']

  // Via `unknown`: relating two `Permix<…>` types expands `check` arg unions.
  return {
    check,
    isReady,
    error,
    permix: permix as unknown as Permix<PermixDefinitionOf<N>>,
  }
}

/**
 * Re-fetch context (e.g. after login/logout), then re-check the page's
 * `definePageMeta({ permix })` rule. On failure: checks deny, page still
 * re-checked, error rethrown. No-op during SSR (context is per request).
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

  // A newer refresh may have started: wait for it.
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
