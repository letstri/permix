import type { ComputedRef } from 'vue'

import {
  computed,
  createError,
  navigateTo,
  showError,
  useNuxtApp,
} from '#imports'

import type { Permix } from '../../../core'
import type { PermixDefinitionOf, PermixInstanceName } from '../../define'
import { isPageAllowed, normalizePageRule } from './guard'
import { getInstance, usePermixAppState } from './state'

export interface UsePermixReturn<N extends PermixInstanceName> {
  /**
   * Reactive check. Returns `false` until the permission context is loaded
   * (`isReady` is `false`), never throws.
   */
  check: Permix<PermixDefinitionOf<N>>['check']
  isReady: ComputedRef<boolean>
  /** The core instance for this Nuxt app (per request during SSR). */
  permix: Permix<PermixDefinitionOf<N>>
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

  const check = ((...args: unknown[]) => {
    // Reading `version` re-renders templates on load and on refresh.
    if (
      state.version.value === 0 ||
      !state.visible.value ||
      !permix.isReady()
    ) {
      return false
    }
    return (permix.check as (...args: unknown[]) => boolean)(...args)
  }) as unknown as Permix<PermixDefinitionOf<N>>['check']

  // Through `unknown`: relating two `Permix<…>` types makes TypeScript expand
  // their `check` argument unions.
  return {
    check,
    isReady,
    permix: permix as unknown as Permix<PermixDefinitionOf<N>>,
  }
}

/**
 * Re-fetch the permission context, e.g. after login or logout, then re-check
 * the current page's `definePageMeta({ permix })` rule.
 *
 * Does nothing during SSR: the server context belongs to the request.
 */
export async function refreshPermix(): Promise<void> {
  if (import.meta.server) {
    return
  }

  const nuxtApp = useNuxtApp()
  const state = usePermixAppState()

  await state.refresh()

  const value = nuxtApp.$router?.currentRoute.value.meta?.permix
  if (!value) {
    return
  }

  const rule = normalizePageRule(value)
  if (isPageAllowed(state, rule)) {
    return
  }

  await nuxtApp.runWithContext(() =>
    rule.redirect
      ? navigateTo(rule.redirect)
      : showError(createError({ statusCode: 403, statusMessage: 'Forbidden' }))
  )
}
