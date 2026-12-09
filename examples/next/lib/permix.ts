import type { Rules, ValidateDefinition } from 'permix'
import { createTemplate } from 'permix'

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

// Shared with client components: no server-only imports (see `lib/permix.server.ts`).
export const adminTemplate = createTemplate<PermissionsDefinition>({
  post: { create: true, read: true, update: true, delete: true },
})

export const guestTemplate = createTemplate<PermissionsDefinition>({
  post: { create: false, read: true, update: false, delete: false },
})

// Single rules source for the server helper and `app/providers.tsx`, so checks agree.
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
