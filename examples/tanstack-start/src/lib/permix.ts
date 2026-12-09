import type { Permix, Rules, ValidateDefinition } from 'permix'
import { createPermix as createCorePermix } from 'permix'
import { createPermix } from 'permix/tanstack-start'

import type { Session } from '@/lib/auth'

export interface Post {
  id: string
  authorId: string
}

export type PermissionsDefinition = ValidateDefinition<{
  post: [
    { name: 'create'; type: Post },
    { name: 'read'; type: Post },
    { name: 'update'; type: Post },
    { name: 'delete'; type: Post },
  ]
}>

export type PermixInstance = Permix<PermissionsDefinition>

export const permix = createPermix<PermissionsDefinition>()

export const adminTemplate = permix.template({
  post: { create: true, read: true, update: true, delete: true },
})

export const guestTemplate = permix.template({
  post: { create: false, read: true, update: false, delete: false },
})

export function createRouterPermix(): PermixInstance {
  return createCorePermix<PermissionsDefinition>()
}

export interface RouterContext {
  permix: PermixInstance
}

// Single rules source: `src/start.ts` sets them per request on the server; the client
// re-applies them after `hydrate()` (booleans only) so function rules like `post.update` work.
export function rulesFor(
  session: Session | null
): Rules<PermissionsDefinition> {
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
}
