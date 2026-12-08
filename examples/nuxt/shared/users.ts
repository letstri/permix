import type { UserContext } from './permix'

export const users = {
  alice: { userId: 'alice', role: 'admin' },
  bob: { userId: 'bob', role: 'user' },
} satisfies Record<string, UserContext>

export type UserName = keyof typeof users

export const posts = [
  { id: '1', title: 'Written by Alice', authorId: 'alice' },
  { id: '2', title: 'Written by Bob', authorId: 'bob' },
]
