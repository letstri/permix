import { createServerFn } from '@tanstack/react-start'
import { getCookie } from '@tanstack/react-start/server'

import type { DemoRole, Session } from '@/lib/auth'
import { getSessionForRole, parseDemoRole } from '@/lib/auth'
import { permix } from '@/lib/permix'

export interface RootLoaderData {
  state: ReturnType<typeof permix.dehydrate>
  session: Session | null
  role: DemoRole
}

export const getRootLoaderData = createServerFn().handler(
  async ({ context }) => {
    // Same parsing as `src/start.ts`: an invalid cookie yields the same fallback session.
    const role = parseDemoRole(getCookie('demo-role'))

    return {
      state: permix.dehydrate(context),
      session: getSessionForRole(role),
      role,
    } satisfies RootLoaderData
  }
)
