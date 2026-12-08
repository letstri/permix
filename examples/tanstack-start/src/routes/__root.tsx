import { TanStackDevtools } from '@tanstack/react-devtools'
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'

import type { RouterContext } from '@/lib/permix'
import { rulesFor } from '@/lib/permix'
import { Providers } from '@/providers'
import { getRootLoaderData } from '@/server/permix'

import appCss from '../styles.css?url'

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Permix TanStack Start Example',
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  beforeLoad: async ({ abortController, context, preload }) => {
    const data = await getRootLoaderData()

    // `defaultPreload: 'intent'` runs `beforeLoad` on hover too. Don't touch
    // the live instance for a preload that may never be navigated to, nor for
    // a navigation a newer one superseded (and aborted) during the `await`:
    // its older session would overwrite the newer rules.
    if (!preload && !abortController.signal.aborted) {
      context.permix.hydrate(data.state)
      // `hydrate()` only restores booleans; re-apply the rules so function
      // rules like `post.update` keep working after navigation.
      context.permix.setup(rulesFor(data.session))
    }

    return data
  },
  component: RootComponent,
  shellComponent: RootDocument,
})

function RootComponent() {
  const { permix, state, session } = Route.useRouteContext()

  return (
    <Providers permix={permix} state={state} session={session}>
      <Outlet />
    </Providers>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-full bg-zinc-50 text-zinc-900 antialiased">
        {children}
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
