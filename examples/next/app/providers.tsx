'use client'

import type { DehydratedState, Permix } from 'permix'
import { createPermix } from 'permix'
import { PermixHydrate, PermixProvider } from 'permix/react'
import { useLayoutEffect, useState } from 'react'

import type { Session } from '@/lib/auth'
import type { PermissionsDefinition } from '@/lib/permix'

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
    permix.setup({
      post: {
        create: !!session,
        read: true,
        // Guests have no `userId`: without the guard, `undefined === undefined`
        // would let them update any post.
        update: (post) => !!session && post?.authorId === session.userId,
        delete: session?.role === 'admin',
      },
    })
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
  // A client component still renders on the server, so a module-level instance
  // would be shared by every request. `useState` gives one instance per request
  // during SSR and one per tab in the browser.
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
