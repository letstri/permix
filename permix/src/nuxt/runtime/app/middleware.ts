import {
  abortNavigation,
  createError,
  defineNuxtRouteMiddleware,
  navigateTo,
} from '#imports'

import type { PermixPageRule } from '../../define'
import { usePermixAppState } from './state'

/**
 * Global route middleware for `definePageMeta({ permix: ... })`.
 */
export default defineNuxtRouteMiddleware(async (to: any) => {
  const rule = to.meta?.permix as PermixPageRule | undefined
  if (!rule) {
    return
  }

  const {
    path,
    instance = 'default',
    redirect,
  } = typeof rule === 'string'
    ? { path: rule, instance: 'default', redirect: undefined }
    : (rule as { path: string; instance?: string; redirect?: string })

  const state = usePermixAppState()

  // Shared pages (prerender / cache / SPA) render without a context on the
  // server. The check runs in the browser once the context is loaded.
  if (import.meta.server && !state.visible.value) {
    return
  }

  await state.resolved

  const permix = state.instances[instance]
  const allowed = Boolean(permix?.isReady() && permix.check(path as never))

  if (allowed) {
    return
  }

  if (redirect) {
    return navigateTo(redirect)
  }

  return abortNavigation(
    createError({ statusCode: 403, statusMessage: 'Forbidden' })
  )
})
