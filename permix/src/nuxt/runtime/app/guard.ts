import type { PermixPageRule } from '../../define'
import type { PermixAppState } from './state'

export interface NormalizedPageRule {
  path: string
  instance: string
  redirect?: string
}

export function normalizePageRule(rule: PermixPageRule): NormalizedPageRule {
  if (typeof rule === 'string') {
    return { path: rule, instance: 'default' }
  }
  const {
    path,
    instance = 'default',
    redirect,
  } = rule as {
    path: string
    instance?: string
    redirect?: string
  }
  return { path, instance, redirect }
}

/** Fails closed: an instance that is missing or not set up denies. */
export function isPageAllowed(
  state: PermixAppState,
  rule: NormalizedPageRule
): boolean {
  const permix = state.instances[rule.instance]
  return Boolean(
    permix?.isReady() &&
    (permix.check as (...args: unknown[]) => boolean)(rule.path)
  )
}

const warned = new Set<string>()

/**
 * Decide a `definePageMeta({ permix })` rule. Returns `undefined` to allow,
 * or the rule to deny.
 */
export async function evaluatePageGuard(
  state: PermixAppState,
  value: PermixPageRule | undefined,
  { server, dev, path }: { server: boolean; dev: boolean; path: string }
): Promise<NormalizedPageRule | undefined> {
  if (!value) {
    return undefined
  }

  // Shared pages (prerender / swr / isr / cache) render without a context on
  // the server: the HTML is the same for everyone and the browser runs the
  // check. A page rule there is a UX layer only.
  if (server && state.shared) {
    if (dev && !warned.has(path)) {
      warned.add(path)
      console.warn(
        `[permix] ${path} has a \`permix\` page rule but its HTML is shared between users (prerender / swr / isr / cache), so the server can't enforce it. Don't render protected data on this page; guard it in server routes with \`requirePermission\`.`
      )
    }
    return undefined
  }

  // Wait for an in-flight refresh too: its context replaces the current one.
  await state.settled()

  const rule = normalizePageRule(value)
  return isPageAllowed(state, rule) ? undefined : rule
}
