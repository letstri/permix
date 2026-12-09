import { createFileRoute, Outlet } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'

import { baseOptions } from '@/lib/layout.shared'
import { source } from '@/lib/source'

const serverLoader = createServerFn({ method: 'GET' }).handler(async () => ({
  pageTree: await source.serializePageTree(source.getPageTree()),
}))

export const Route = createFileRoute('/docs')({
  component: Layout,
  loader: () => serverLoader(),
  staleTime: Infinity,
})

function Layout() {
  const { pageTree } = useFumadocsLoader(Route.useLoaderData())

  return (
    <DocsLayout {...baseOptions()} tree={pageTree}>
      <Outlet />
    </DocsLayout>
  )
}
