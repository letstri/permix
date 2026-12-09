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

    // `defaultPreload: 'intent'` runs `beforeLoad` on hover. Skip preloads and navigations
    // superseded (aborted) during the `await`: their older session would overwrite newer rules.
    if (!preload && !abortController.signal.aborted) {
      context.permix.hydrate(data.state)
      // `hydrate()` restores booleans only; re-apply so `post.update` works after navigation.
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
