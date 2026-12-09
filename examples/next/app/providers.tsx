'use client'

import type { DehydratedState, Permix } from 'permix'
import { createPermix } from 'permix'
import { PermixHydrate, PermixProvider } from 'permix/react'
import { useLayoutEffect, useState } from 'react'

import type { Session } from '@/lib/auth'
import type { PermissionsDefinition } from '@/lib/permix'
import { rulesFor } from '@/lib/permix'

function ClientRulesSetup({
  permix,
  session,
  children,
}: {
  permix: Permix<PermissionsDefinition>
  session: Session | null
  children: React.ReactNode
}) {
  useLayoutEffect(() => {
    // Same rules as the server, restoring function rules lost in dehydration.
    permix.setup(rulesFor(session))
  }, [permix, session])

  return children
}

export function Providers({
  state,
  session,
  children,
}: {
  state: DehydratedState<PermissionsDefinition>
  session: Session | null
  children: React.ReactNode
}) {
  // Client components also render on the server: a module-level instance would be
  // shared across requests. `useState` = one per request (SSR), one per tab.
  // eslint-disable-next-line react/hook-use-state
  const [permix] = useState(() => createPermix<PermissionsDefinition>())

  return (
    <PermixProvider permix={permix}>
      <PermixHydrate state={state}>
        <ClientRulesSetup permix={permix} session={session}>
          {children}
        </ClientRulesSetup>
      </PermixHydrate>
    </PermixProvider>
  )
}
