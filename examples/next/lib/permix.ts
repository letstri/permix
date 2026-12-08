import type { ValidateDefinition } from 'permix'
import { createTemplate } from 'permix'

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

// Shared with client components, so no server-only imports here. The server
// helper lives in `lib/permix.server.ts`.
export const adminTemplate = createTemplate<PermissionsDefinition>({
  post: { create: true, read: true, update: true, delete: true },
})

export const guestTemplate = createTemplate<PermissionsDefinition>({
  post: { create: false, read: true, update: false, delete: false },
})
