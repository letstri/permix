import { createFileRoute, notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  EditOnGitHub,
  MarkdownCopyButton,
  PageLastUpdate,
  ViewOptionsPopover,
} from 'fumadocs-ui/layouts/docs/page'
import { Suspense, use } from 'react'

import { useMDXComponents } from '@/components/mdx'
import { docs } from '@/lib/docs'
import { appName, getPageImageUrl, gitConfig, siteUrl } from '@/lib/shared'
import { source } from '@/lib/source'

const serverLoader = createServerFn({ method: 'GET' })
  .validator((slugs: string[]) => slugs)
  .handler(async ({ data: slugs }) => {
    const page = source.getPage(slugs)
    if (!page) {
      throw notFound()
    }

    return {
      path: page.path,
      title: page.data.title,
      description: page.data.description,
      markdownUrl: `${page.url}.md`,
      imageUrl: getPageImageUrl(page),
      lastModified: page.data.lastModified?.getTime(),
    }
  })

export const Route = createFileRoute('/docs/$')({
  component: Page,
  loader: async ({ params }) => {
    const slugs = params._splat?.split('/') ?? []
    const data = await serverLoader({ data: slugs })
    await docs.getPage(data.path)?.preload()
    return data
  },
  head: ({ loaderData }) =>
    loaderData
      ? {
          meta: [
            { title: `${loaderData.title} | ${appName}` },
            { name: 'description', content: loaderData.description },
            { property: 'og:title', content: loaderData.title },
            { property: 'og:description', content: loaderData.description },
            { property: 'og:image', content: siteUrl + loaderData.imageUrl },
          ],
        }
      : {},
})

function Content({
  path,
  markdownUrl,
  lastModified,
}: {
  path: string
  markdownUrl: string
  lastModified?: number
}) {
  const page = docs.getPage(path)
  if (!page) {
    throw new Error(`Unknown page: ${path}`)
  }

  const { toc } = use(page.load())
  const MDX = page.body
  const githubUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}/blob/${gitConfig.branch}/docs/content/docs/${encodeURI(path)}`

  return (
    <DocsPage toc={toc} tableOfContent={{ style: 'clerk' }} full={page.full}>
      <DocsTitle>{page.title}</DocsTitle>
      <DocsDescription className="mb-0">{page.description}</DocsDescription>
      <div className="-mt-4 flex flex-row items-center gap-2 border-b pb-6">
        <MarkdownCopyButton markdownUrl={markdownUrl} />
        <ViewOptionsPopover markdownUrl={markdownUrl} githubUrl={githubUrl} />
      </div>
      <DocsBody>
        <MDX components={useMDXComponents()} />
      </DocsBody>
      <div className="mt-8 flex flex-row flex-wrap items-center justify-between gap-4">
        <EditOnGitHub href={githubUrl} />
        {lastModified && <PageLastUpdate date={new Date(lastModified)} />}
      </div>
    </DocsPage>
  )
}

function Page() {
  const { path, markdownUrl, lastModified } = Route.useLoaderData()

  return (
    <Suspense>
      <Content
        path={path}
        markdownUrl={markdownUrl}
        lastModified={lastModified}
      />
    </Suspense>
  )
}
