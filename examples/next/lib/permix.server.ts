import { createPermix } from 'permix/next'

import { getSession } from '@/lib/auth'
import type { PermissionsDefinition } from '@/lib/permix'
import { adminTemplate, guestTemplate } from '@/lib/permix'

// Resolves the rules once per request, the first time a layout, page or route
// handler uses it, so render order doesn't matter. Its methods are async.
export const permix = createPermix<PermissionsDefinition>(async () => {
  const session = await getSession()

  if (!session) {
    return guestTemplate()
  }

  if (session.role === 'admin') {
    return adminTemplate()
  }

  return {
    post: {
      create: true,
      read: true,
      update: (post) => post?.authorId === session.userId,
      delete: false,
    },
  }
})
