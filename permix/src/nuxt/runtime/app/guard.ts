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

/** Fails closed: missing or unset instance denies. */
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

/** Evaluate `definePageMeta({ permix })`: `undefined` allows, the rule denies. */
export async function evaluatePageGuard(
  state: PermixAppState,
  value: PermixPageRule | undefined,
  { server, dev, path }: { server: boolean; dev: boolean; path: string }
): Promise<NormalizedPageRule | undefined> {
  if (!value) {
    return undefined
  }

  // Shared pages (prerender/swr/isr/cache) SSR without context; the browser
  // checks, so the page rule is UX only.
  if (server && state.shared) {
    if (dev && !warned.has(path)) {
      warned.add(path)
      console.warn(
        `[permix] ${path} has a \`permix\` page rule but its HTML is shared between users (prerender / swr / isr / cache), so the server can't enforce it. Don't render protected data on this page; guard it in server routes with \`requirePermission\`.`
      )
    }
    return undefined
  }

  // Await in-flight refresh: its context replaces the current one.
  await state.settled()

  const rule = normalizePageRule(value)
  return isPageAllowed(state, rule) ? undefined : rule
}
