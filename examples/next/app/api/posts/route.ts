import { permix } from '@/lib/permix.server'

export async function POST() {
  // No layout here; the helper resolves rules on first use.
  if (!(await permix.check('post.create'))) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  return Response.json({ ok: true, message: 'Post created (demo)' })
}
