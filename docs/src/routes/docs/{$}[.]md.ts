import { createFileRoute } from '@tanstack/react-router'

import { serveLlms } from '@/lib/source'

export const Route = createFileRoute('/docs/{$}.md')({
  server: {
    handlers: {
      GET: ({ request }) => serveLlms(request),
    },
  },
})
