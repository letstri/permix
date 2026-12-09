import * as icons from '@remixicon/react'
import { llms, loader } from 'fumadocs-core/source'
import { createElement } from 'react'

import { docs } from './docs'
import { docsRoute, siteUrl } from './shared'

export const source = loader({
  source: docs.toFumadocsSource(),
  baseUrl: docsRoute,
  icon(icon) {
    if (!icon) {
      return
    }

    if (icon in icons) {
      return createElement(icons[icon as keyof typeof icons])
    }

    throw new Error(`Icon not found: ${icon}`)
  },
})

export const docsLlms = llms(source, {
  renderPage: async (page) => `# ${page.data.title}
URL: ${siteUrl}${page.url}

${page.data.description ?? ''}

${await page.data.getText('processed')}`,
})

export async function serveLlms(request: Request) {
  // The prerenderer requests `/llms.txt/`: `serve` only matches the bare path.
  const pathname = new URL(request.url).pathname.replace(/(.)\/$/, '$1')

  return (await docsLlms.serve(pathname)) ?? new Response(null, { status: 404 })
}
