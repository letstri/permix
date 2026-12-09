import {
  abortNavigation,
  createError,
  defineNuxtRouteMiddleware,
  navigateTo,
} from '#imports'

import { evaluatePageGuard } from './guard'
import { usePermixAppState } from './state'

/**
 * Global route middleware for `definePageMeta({ permix: ... })`.
 */
export default defineNuxtRouteMiddleware(async (to: any) => {
  const denied = await evaluatePageGuard(usePermixAppState(), to.meta?.permix, {
    server: Boolean(import.meta.server),
    dev: Boolean(import.meta.dev),
    path: to.path,
  })

  if (!denied) {
    return
  }

  if (denied.redirect) {
    return navigateTo(denied.redirect)
  }

  // `fatal`: Nuxt's router only shows the error page for a fatal error on
  // client-side navigation; a non-fatal one just cancels it silently.
  return abortNavigation(
    createError({ statusCode: 403, statusMessage: 'Forbidden', fatal: true })
  )
})
