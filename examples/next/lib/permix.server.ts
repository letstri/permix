import { getSession } from '@/lib/auth'
import { adminTemplate, guestTemplate, permix } from '@/lib/permix'

// Every server entry point (layouts, pages, route handlers, server actions)
// awaits this before checking. Within one render the callback runs once, so a
// page that renders before its layout still sees the request's rules.
export function loadPermix() {
  return permix.load(async () => {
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
}
