import type { DehydratedState } from 'permix'
import { PermixHydrate, PermixProvider } from 'permix/react'
import { useLayoutEffect } from 'react'

import type { Session } from '@/lib/auth'
import type { PermissionsDefinition, PermixInstance } from '@/lib/permix'
import { rulesFor } from '@/lib/permix'

function ClientRulesSetup({
  permix,
  session,
  children,
}: {
  permix: PermixInstance
  session: Session | null
  children: React.ReactNode
}) {
  // `hydrate()` restores booleans only; `setup()` restores the `post.update` function rule
  // and sets `isReady()`. `PermixHydrate` then ignores new state, so this re-runs only on session change.
  useLayoutEffect(() => {
    permix.setup(rulesFor(session))
  }, [permix, session])

  return children
}

export function Providers({
  permix,
  state,
  session,
  children,
}: {
  permix: PermixInstance
  state: DehydratedState<PermissionsDefinition>
  session: Session | null
  children: React.ReactNode
}) {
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
