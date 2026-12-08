import { definePermix } from 'permix/nuxt/define'

export interface Post {
  id: string
  title: string
  authorId: string
}

export interface UserContext {
  userId: string | null
  role: 'admin' | 'user' | 'guest'
}

export default definePermix<
  {
    post: [
      'create',
      'read',
      { name: 'update'; type: Post },
      { name: 'delete'; type: Post },
    ]
    admin: ['access']
  },
  UserContext
>(({ userId, role }) => ({
  post: {
    create: role !== 'guest',
    read: true,
    // Function rules run on the client too: the browser gets the context,
    // not dehydrated booleans.
    update: (post) => role === 'admin' || post?.authorId === userId,
    delete: role === 'admin',
  },
  admin: {
    access: role === 'admin',
  },
}))
