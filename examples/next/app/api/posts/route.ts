import { loadPermix } from '@/lib/permix.server'

export async function POST() {
  // Route handlers don't render the layout, so load the rules here too. Use
  // the returned instance: React's `cache()` isn't request-scoped here.
  const permix = await loadPermix()

  if (!permix.check('post.create')) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  return Response.json({ ok: true, message: 'Post created (demo)' })
}
