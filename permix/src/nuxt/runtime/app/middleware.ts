import {
  abortNavigation,
  createError,
  defineNuxtRouteMiddleware,
  navigateTo,
} from '#imports'

import { evaluatePageGuard } from './guard'
import { usePermixAppState } from './state'

/** Global route middleware for `definePageMeta({ permix })`. */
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

  // `fatal`: on client navigation, non-fatal errors cancel silently (no error page).
  return abortNavigation(
    createError({ statusCode: 403, statusMessage: 'Forbidden', fatal: true })
  )
})
