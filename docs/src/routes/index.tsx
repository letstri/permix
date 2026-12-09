import {
  RiArrowRightLine,
  RiCodeSSlashLine,
  RiGithubFill,
  RiPuzzle2Line,
  RiRobot2Line,
  RiShieldCheckLine,
} from '@remixicon/react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import {
  CodeBlockTab,
  CodeBlockTabs,
  CodeBlockTabsList,
  CodeBlockTabsTrigger,
} from 'fumadocs-ui/components/codeblock'
import { HomeLayout } from 'fumadocs-ui/layouts/home'

import { getMDXComponents } from '@/components/mdx'
import { homeOptions } from '@/lib/layout.shared'
import { appDescription, githubUrl } from '@/lib/shared'
import { source } from '@/lib/source'

import InitCode from './-code/init.mdx'
import SetupCode from './-code/setup.mdx'
import UsageCode from './-code/usage.mdx'

const integrationsLoader = createServerFn({ method: 'GET' }).handler(() =>
  source.getPageTree().children.flatMap((node) => {
    const page = node.type === 'page' ? source.getNodePage(node) : undefined

    return page?.slugs[0] === 'integrations'
      ? [{ url: page.url, title: page.data.title }]
      : []
  })
)

export const Route = createFileRoute('/')({
  component: Home,
  loader: () => integrationsLoader(),
})

const samples = [
  { value: 'init', title: 'permix.ts', Code: InitCode },
  { value: 'setup', title: 'setup.ts', Code: SetupCode },
  { value: 'usage', title: 'usage.ts', Code: UsageCode },
]

const features = [
  {
    icon: RiShieldCheckLine,
    title: 'Type-safe',
    description:
      'Entities and actions come from one typed schema, with autocompletion on every check.',
  },
  {
    icon: RiPuzzle2Line,
    title: 'Framework agnostic',
    description:
      'One core, with adapters for React, Vue, Svelte, Solid and the servers you already run.',
  },
  {
    icon: RiCodeSSlashLine,
    title: 'Simple DX',
    description:
      'Define, set up, check. No classes, no decorators, no runtime schema to keep in sync.',
  },
  {
    icon: RiRobot2Line,
    title: 'Agent-ready',
    description:
      'Agents read every permission from the schema, and the compiler catches the ones they invent.',
  },
]

const buttonClass =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm transition-colors [&_svg]:size-4'

function Home() {
  const integrations = Route.useLoaderData()
  const components = getMDXComponents()

  return (
    <HomeLayout {...homeOptions()}>
      <main className="mx-auto flex w-full max-w-(--fd-layout-width) flex-1 flex-col gap-20 px-4 py-16 md:px-8 md:py-24">
        <section className="grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          <div className="flex flex-col items-start gap-6">
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              Type-safe permissions for JavaScript
            </h1>
            <p className="text-fd-muted-foreground max-w-xl text-lg text-pretty">
              {appDescription}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/docs/$"
                params={{ _splat: 'quick-start' }}
                className={`${buttonClass} bg-fd-primary text-fd-primary-foreground hover:bg-fd-primary/80`}
              >
                Get started
                <RiArrowRightLine aria-hidden />
              </Link>
              <a
                href={githubUrl}
                className={`${buttonClass} text-fd-foreground hover:bg-fd-accent`}
              >
                <RiGithubFill aria-hidden />
                GitHub
              </a>
            </div>
          </div>
          <CodeBlockTabs defaultValue={samples[0].value} className="my-0">
            <CodeBlockTabsList>
              {samples.map((sample) => (
                <CodeBlockTabsTrigger key={sample.value} value={sample.value}>
                  {sample.title}
                </CodeBlockTabsTrigger>
              ))}
            </CodeBlockTabsList>
            {samples.map(({ value, Code }) => (
              <CodeBlockTab key={value} value={value}>
                <Code components={components} />
              </CodeBlockTab>
            ))}
          </CodeBlockTabs>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {features.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="bg-fd-card flex flex-col gap-3 rounded-xl p-5 ring ring-(--color-fd-border)"
            >
              <Icon aria-hidden className="text-fd-primary size-5" />
              <h2 className="font-medium">{title}</h2>
              <p className="text-fd-muted-foreground text-sm text-pretty">
                {description}
              </p>
            </div>
          ))}
        </section>

        <section className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-xl font-semibold tracking-tight">
              Works with your stack
            </h2>
            <p className="text-fd-muted-foreground text-sm">
              First-party integrations for clients, servers and data layers.
            </p>
          </div>
          <ul className="flex flex-wrap gap-2">
            {integrations.map((integration) => (
              <li key={integration.url}>
                <Link
                  to={integration.url}
                  className="bg-fd-card hover:bg-fd-accent text-fd-foreground inline-flex h-8 items-center rounded-lg px-3 text-sm ring ring-(--color-fd-border) transition-colors"
                >
                  {integration.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </HomeLayout>
  )
}
