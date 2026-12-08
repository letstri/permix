'use client'

import { usePermix } from 'permix/react'

import type { PermissionsDefinition, Post } from '@/lib/permix'

export function EditButton({ post }: { post: Post }) {
  // Checks use the client instance from the nearest `PermixProvider`; the
  // type argument only types the paths.
  const { check } = usePermix<PermissionsDefinition>()

  if (!check('post.update', post)) {
    return null
  }

  return (
    <button
      type="button"
      className="rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
    >
      Edit post
    </button>
  )
}
