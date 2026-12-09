import { redirect } from '@tanstack/react-router'
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start'
import { isMarkdownPreferred } from 'fumadocs-core/negotiation'

import { docsRoute } from '@/lib/shared'

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === 'serverFn',
})

const llmMiddleware = createMiddleware().server(({ next, request }) => {
  const url = new URL(request.url)

  if (
    url.pathname.startsWith(docsRoute) &&
    !/\.(md|txt)$/.test(url.pathname) &&
    isMarkdownPreferred(request)
  ) {
    url.pathname += '.md'

    throw redirect({ href: url.href, headers: { Vary: 'Accept' } })
  }

  return next()
})

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware, llmMiddleware],
}))
